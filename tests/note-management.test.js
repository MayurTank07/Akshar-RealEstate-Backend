import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

dotenv.config();
const originalUri = process.env.AKSHAR_TEST_MONGODB_URI;
if (!originalUri) {
  throw new Error("Set AKSHAR_TEST_MONGODB_URI to an isolated local MongoDB instance before running backend tests.");
}
const testMongoUrl = new URL(originalUri);
if (!["127.0.0.1", "localhost", "[::1]"].includes(testMongoUrl.hostname) || testMongoUrl.protocol !== "mongodb:") {
  throw new Error("Backend tests require a loopback mongodb:// URI; remote databases are not allowed.");
}
const temporaryDbName = `akshar_note_test_${process.pid}_${Date.now()}`;
testMongoUrl.pathname = `/${temporaryDbName}`;
process.env.MONGODB_URI = testMongoUrl.toString();
process.env.MONGO_URI = testMongoUrl.toString();
process.env.NODE_ENV = "test";

let app;
let server;
let Staff;
let Note;
let Activity;
let Counter;
let baseUrl;
let admin;
let secondAdmin;
let supervisorOne;
let supervisorTwo;
let disabledSupervisor;

function token(staff, kind = "staff") {
  return jwt.sign({ sub: String(staff._id), role: staff.role, kind, version: 0 }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
}

async function request(path, staff, method = "GET", body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...(staff ? { Authorization: `Bearer ${token(staff)}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  if (!process.env.JWT_SECRET) throw new Error("Set JWT_SECRET before running backend tests.");
  ({ default: app } = await import("../src/app.js"));
  ({ Staff } = await import("../src/models/Staff.js"));
  ({ Note } = await import("../src/models/Note.js"));
  ({ Activity } = await import("../src/models/Activity.js"));
  ({ Counter } = await import("../src/models/Counter.js"));
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
  assert.equal(mongoose.connection.name, temporaryDbName, "Tests must use an isolated database");
  await Promise.all([Staff.createCollection(), Note.createCollection(), Activity.createCollection(), Counter.createCollection()]);
  await Promise.all([Staff.init(), Note.init(), Activity.init(), Counter.init()]);
  [admin, secondAdmin, supervisorOne, supervisorTwo, disabledSupervisor] = await Staff.create([
    { name: "Test Admin", email: "note-admin@example.test", passwordHash: "unused", role: "admin", status: "active" },
    { name: "Second Admin", email: "note-admin-two@example.test", passwordHash: "unused", role: "admin", status: "active" },
    { name: "Nilesh Test", email: "note-supervisor-one@example.test", passwordHash: "unused", role: "supervisor", status: "active" },
    { name: "Second Test", email: "note-supervisor-two@example.test", passwordHash: "unused", role: "supervisor", status: "active" },
    { name: "Disabled Test", email: "note-disabled@example.test", passwordHash: "unused", role: "supervisor", status: "disabled" },
  ]);
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState) {
    if (mongoose.connection.name === temporaryDbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test("note CRUD, recipient isolation, broadcast reads, and activity notifications", async () => {
  const createPayload = {
    title: "Verify documents", description: "Please review the property documents.", priority: "high",
    recipientType: "supervisor", supervisorId: String(supervisorOne._id), clientRequestId: crypto.randomUUID(),
  };
  const created = await request("/api/admin/notes", admin, "POST", createPayload);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal((await request("/api/admin/notes/recipients", admin)).body.data.length, 2);
  assert.equal((await request("/api/admin/notes/recipients", supervisorOne)).status, 403);
  assert.equal((await request("/api/admin/notes/not-an-id", admin)).status, 422);
  assert.equal((await request("/api/admin/notes", admin, "POST", { title: " ", description: "No title", recipientType: "supervisor", supervisorId: String(supervisorOne._id) })).status, 422);
  assert.equal((await request("/api/admin/notes", admin, "POST", { title: "No recipient", description: "Missing recipient", recipientType: "supervisor" })).status, 422);
  assert.equal((await request("/api/admin/notes", admin, "POST", { title: "Invalid target", description: "Cannot target Admin", recipientType: "admin" })).status, 403);
  const repeatedCreate = await request("/api/admin/notes", admin, "POST", createPayload);
  assert.equal(repeatedCreate.status, 200);
  assert.equal(repeatedCreate.body.data._id, created.body.data._id);
  const privateId = created.body.data._id;
  assert.match(created.body.data.noteCode, /^AETP-NOTE-\d{6}$/);
  assert.equal(created.body.data.recipientCount, 1);
  const otherAdminView = await request(`/api/admin/notes/${created.body.data._id}`, secondAdmin);
  assert.equal(otherAdminView.status, 200);
  assert.equal(otherAdminView.body.data.sent, true);
  assert.equal(otherAdminView.body.data.owned, false);
  assert.equal((await request("/api/admin/notes?tab=sent", secondAdmin)).body.pagination.total, 1);
  assert.equal((await request("/api/admin/notes/summary", secondAdmin)).body.data.sent, 1);
  assert.equal((await request(`/api/admin/notes/${created.body.data._id}`, secondAdmin, "PUT", { title: "No", description: "No", priority: "normal" })).status, 403);

  const oneNotifications = await request("/api/admin/notifications", supervisorOne);
  const twoNotifications = await request("/api/admin/notifications", supervisorTwo);
  assert.equal(oneNotifications.body.data.unreadCount, 1);
  assert.equal(oneNotifications.body.data.notifications[0].referenceId, privateId);
  assert.equal(twoNotifications.body.data.unreadCount, 0);
  assert.equal((await request(`/api/admin/notifications/${oneNotifications.body.data.notifications[0]._id}/read`, supervisorTwo, "PUT")).status, 200);
  assert.equal((await request("/api/admin/notifications", supervisorOne)).body.data.unreadCount, 1, "Another Supervisor must not change this notification");
  assert.equal((await request(`/api/admin/notes/${privateId}`, supervisorTwo)).status, 404);
  assert.equal((await request(`/api/admin/notes/${privateId}`, supervisorOne)).status, 200);
  assert.equal((await request(`/api/admin/notes/${privateId}`, supervisorTwo, "PUT", { title: "No", description: "No", priority: "normal" })).status, 404);
  assert.equal((await request(`/api/admin/notes/${privateId}/read`, supervisorTwo, "PUT")).status, 404);
  assert.equal((await request(`/api/admin/notes/${privateId}`, supervisorTwo, "DELETE")).status, 404);
  assert.equal((await request(`/api/admin/notes/${privateId}`, supervisorOne, "PUT", { title: "No", description: "No", priority: "normal" })).status, 403);
  assert.equal((await request("/api/admin/notes", null)).status, 401);

  await request(`/api/admin/notifications/${oneNotifications.body.data.notifications[0]._id}/read`, supervisorOne, "PUT");
  assert.equal((await request(`/api/admin/notes/${privateId}`, supervisorOne)).body.data.read, false, "Notification read alone must not read the note");
  const read = await request(`/api/admin/notes/${privateId}/read`, supervisorOne, "PUT");
  assert.equal(read.body.data.read, true);
  assert.equal(read.body.data.updatedAt, created.body.data.updatedAt, "Reading must not change the note content timestamp");
  const firstReadAt = read.body.data.recipients[0].readAt;
  const reread = await request(`/api/admin/notes/${privateId}/read`, supervisorOne, "PUT");
  assert.equal(reread.body.data.recipients[0].readAt, firstReadAt);
  assert.equal((await request("/api/admin/notes/summary", supervisorOne)).body.data.unread, 0);
  assert.equal((await request("/api/admin/notifications", supervisorOne)).body.data.unreadCount, 0);
  assert.equal((await request(`/api/admin/notes/${privateId}/unread`, supervisorOne, "PUT")).status, 404);
  assert.equal((await request(`/api/admin/notes/${privateId}`, supervisorOne)).body.data.read, true);

  const edited = await request(`/api/admin/notes/${privateId}`, admin, "PUT", { title: "Verify documents today", description: "Updated instructions.", priority: "urgent" });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  assert.equal(edited.body.data.readCount, 0);
  const updatedNotifications = await request("/api/admin/notifications", supervisorOne);
  assert.equal(updatedNotifications.body.data.unreadCount, 1);
  assert.equal(updatedNotifications.body.data.notifications[0].title, "Note Updated");
  assert.equal(updatedNotifications.body.data.notifications[0].priority, "urgent");
  const notificationsBeforeNoop = await Activity.countDocuments({ referenceType: "note", referenceId: privateId });
  const noopEdit = await request(`/api/admin/notes/${privateId}`, admin, "PUT", { title: "Verify documents today", description: "Updated instructions.", priority: "urgent" });
  assert.equal(noopEdit.body.changed, false);
  assert.equal(await Activity.countDocuments({ referenceType: "note", referenceId: privateId }), notificationsBeforeNoop);

  const broadcast = await request("/api/admin/notes", admin, "POST", { title: "Team update", description: "All active Supervisors, please read.", recipientType: "all_supervisors" });
  assert.equal(broadcast.status, 201, JSON.stringify(broadcast.body));
  const broadcastId = broadcast.body.data._id;
  assert.equal(broadcast.body.data.recipientCount, 2);
  assert.equal((await request(`/api/admin/notes/${broadcastId}`, disabledSupervisor)).status, 401);
  assert.equal((await request(`/api/admin/notes/${broadcastId}/read`, supervisorOne, "PUT")).body.data.readCount, 1);
  assert.equal((await request(`/api/admin/notes/${broadcastId}`, admin)).body.data.readCount, 1);
  assert.equal((await request(`/api/admin/notes/${broadcastId}`, supervisorTwo)).body.data.recipients.length, 1);
  assert.equal((await request(`/api/admin/notes/${broadcastId}`, supervisorTwo)).body.data.read, false);
  const lateSupervisor = await Staff.create({ name: "Late Test", email: "note-supervisor-late@example.test", passwordHash: "unused", role: "supervisor", status: "active" });
  assert.equal((await request(`/api/admin/notes/${broadcastId}`, lateSupervisor)).status, 404, "Historical broadcasts must not gain new recipients");
  assert.equal((await request("/api/admin/notes?tab=received", lateSupervisor)).body.pagination.total, 0);
  const filtered = await request("/api/admin/notes?tab=received&priority=normal&readStatus=unread&limit=1", supervisorTwo);
  assert.equal(filtered.body.pagination.total, 1);
  assert.equal(filtered.body.data[0]._id, broadcastId);
  const firstPage = await request("/api/admin/notes?tab=received&limit=1&page=1&order=asc", supervisorOne);
  assert.equal(firstPage.body.pagination.total, 2);
  assert.equal(firstPage.body.pagination.pages, 2);
  assert.equal((await request(`/api/admin/notes?search=${encodeURIComponent(broadcast.body.data.noteCode)}`, admin)).body.pagination.total, 1);
  assert.equal((await request("/api/admin/notes?search=DOCUMENTS", supervisorOne)).body.pagination.total, 1);
  assert.equal((await request(`/api/admin/notes?supervisorId=${supervisorTwo._id}`, admin)).body.pagination.total, 1);
  assert.equal((await request("/api/admin/notes?from=2026-01-01&to=2026-01-02", admin)).body.pagination.total, 0);
  assert.equal((await request("/api/admin/notes?from=2026-12-31&to=2026-01-01", admin)).status, 422);
  assert.equal((await request("/api/admin/notes?supervisorId=not-an-id", supervisorOne)).status, 422);
  assert.equal((await request(`/api/admin/notes?supervisorId=${supervisorOne._id}`, supervisorOne)).status, 403);
  await request("/api/admin/notifications/read-all", supervisorTwo, "PUT");
  assert.equal((await request(`/api/admin/notes/${broadcastId}`, supervisorTwo)).body.data.read, false, "Clearing notifications must not read the note");

  const supervisorCreated = await request("/api/admin/notes", supervisorOne, "POST", { title: "Site visit", description: "Please review the visit report.", recipientType: "admin" });
  assert.equal(supervisorCreated.status, 201, JSON.stringify(supervisorCreated.body));
  assert.equal((await request("/api/admin/notes", supervisorOne, "POST", { title: "Invalid", description: "No direct messages.", recipientType: "supervisor", supervisorId: String(supervisorTwo._id) })).status, 403);
  assert.equal((await request("/api/admin/notes", supervisorOne, "POST", { title: "Invalid", description: "Spoofed sender.", recipientType: "admin", senderId: String(admin._id) })).status, 422);
  assert.equal((await request("/api/admin/notes/summary", admin)).body.data.received, 1);
  assert.equal((await request("/api/admin/notes?tab=sent&search=TEAM%20UPDATE", admin)).body.pagination.total, 1);
  const supervisorEdited = await request(`/api/admin/notes/${supervisorCreated.body.data._id}`, supervisorOne, "PUT", { title: "Site visit revised", description: "Updated visit report.", priority: "high" });
  assert.equal(supervisorEdited.status, 200);
  assert.equal((await request("/api/admin/notifications", admin)).body.data.notifications[0].title, "Note Updated by Supervisor");
  assert.equal((await request(`/api/admin/notes/${supervisorCreated.body.data._id}`, supervisorOne, "DELETE")).status, 200);
  assert.equal(await Activity.countDocuments({ referenceType: "note", referenceId: supervisorCreated.body.data._id }), 0);

  const deleted = await request(`/api/admin/notes/${privateId}`, admin, "DELETE");
  assert.equal(deleted.status, 200);
  assert.equal((await request(`/api/admin/notes/${privateId}`, supervisorOne)).status, 404);
  assert.equal(await Activity.countDocuments({ referenceType: "note", referenceId: privateId }), 0);
  assert.equal(await Note.countDocuments({}), 1);

  const concurrentPayload = {
    title: "One logical note", description: "A concurrent submit should create one note.",
    recipientType: "supervisor", supervisorId: String(supervisorOne._id), clientRequestId: crypto.randomUUID(),
  };
  const concurrentResults = await Promise.all([
    request("/api/admin/notes", admin, "POST", concurrentPayload),
    request("/api/admin/notes", admin, "POST", concurrentPayload),
  ]);
  assert.deepEqual(concurrentResults.map((result) => result.status).sort(), [200, 201], JSON.stringify(concurrentResults));
  assert.equal(concurrentResults[0].body.data._id, concurrentResults[1].body.data._id);
  assert.equal(await Activity.countDocuments({ referenceType: "note", referenceId: concurrentResults[0].body.data._id }), 1);

  await request("/api/admin/notifications/read-all", admin, "PUT");
  await Activity.insertMany(Array.from({ length: 25 }, (_, index) => ({
    type: "QA_EVENT", title: `QA event ${index + 1}`, category: "general", targetStaffIds: [admin._id],
  })));
  const manyNotifications = await request("/api/admin/notifications", admin);
  assert.equal(manyNotifications.body.data.unreadCount, 25);
  assert.equal(manyNotifications.body.data.notifications.length, 20);
  const firstNotificationId = manyNotifications.body.data.notifications[0]._id;
  await request(`/api/admin/notifications/${firstNotificationId}/read`, admin, "PUT");
  const afterOneRead = await request("/api/admin/notifications", admin);
  assert.equal(afterOneRead.body.data.unreadCount, 24);
  assert.equal(afterOneRead.body.data.notifications.length, 20);
  assert.equal(afterOneRead.body.data.notifications[0].read, false, "Unread items should remain first");
  assert.equal(afterOneRead.body.data.notifications.some((item) => item._id === firstNotificationId), false, "The next unread item should replace the read item");
  await request("/api/admin/notifications/read-all", admin, "PUT");
  assert.equal((await request("/api/admin/notifications", admin)).body.data.unreadCount, 0);

  await Staff.updateMany({ role: "supervisor" }, { $set: { status: "disabled" } });
  assert.equal((await request("/api/admin/notes", admin, "POST", { title: "No recipients", description: "Should fail safely.", recipientType: "all_supervisors" })).status, 422);
});
