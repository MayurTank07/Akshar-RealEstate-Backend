import mongoose from "mongoose";
import { Activity } from "../models/Activity.js";
import { Counter } from "../models/Counter.js";
import { Note } from "../models/Note.js";
import { Staff } from "../models/Staff.js";
import { ApiError } from "../utils/ApiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { escapeRegExp } from "../utils/escapeRegExp.js";

const sameId = (left, right) => String(left) === String(right);
const isSender = (note, user) => sameId(note.senderId, user._id);
const isRecipient = (note, user) => note.recipients.some((item) => sameId(item.staffId, user._id));

function accessScope(user) {
  if (user.role === "admin") {
    return { $or: [{ senderRole: "admin" }, { "recipients.staffId": user._id }] };
  }
  return { $or: [{ senderId: user._id }, { "recipients.staffId": user._id }] };
}

function recipientView(note, user) {
  const plain = note.toObject ? note.toObject() : note;
  const owned = isSender(plain, user);
  const sent = user.role === "admin" ? plain.senderRole === "admin" : owned;
  const received = isRecipient(plain, user);
  const ownRecipient = plain.recipients.find((item) => sameId(item.staffId, user._id));
  const recipients = user.role === "admin" || sent
    ? plain.recipients
    : ownRecipient ? [ownRecipient] : [];
  return {
    ...plain,
    recipients,
    sent,
    owned,
    received,
    read: received ? Boolean(ownRecipient?.readAt) : plain.recipients.every((item) => Boolean(item.readAt)),
    readCount: plain.recipients.filter((item) => Boolean(item.readAt)).length,
    recipientCount: plain.recipients.length,
  };
}

async function intendedRecipients(body, user, session) {
  if (user.role === "supervisor") {
    if (body.recipientType !== "admin" || body.supervisorId) {
      throw new ApiError(403, "Supervisors can send notes only to Admin");
    }
    const admins = await Staff.find({ role: "admin", status: "active" }).select("name role").session(session).lean();
    if (!admins.length) throw new ApiError(422, "No active Admin is available");
    return admins.map((staff) => ({ staffId: staff._id, name: staff.name, role: staff.role }));
  }
  if (body.recipientType === "admin") throw new ApiError(403, "Admin notes must target Supervisors");
  if (body.recipientType === "supervisor") {
    if (!body.supervisorId) throw new ApiError(422, "Select an active Supervisor");
    const supervisor = await Staff.findOne({ _id: body.supervisorId, role: "supervisor", status: "active" }).select("name role").session(session).lean();
    if (!supervisor) throw new ApiError(422, "Selected Supervisor is not active");
    return [{ staffId: supervisor._id, name: supervisor.name, role: supervisor.role }];
  }
  if (body.supervisorId) throw new ApiError(422, "A Supervisor ID is not valid for a broadcast note");
  const supervisors = await Staff.find({ role: "supervisor", status: "active" }).select("name role").sort({ name: 1 }).session(session).lean();
  if (!supervisors.length) throw new ApiError(422, "No active Supervisors are available");
  return supervisors.map((staff) => ({ staffId: staff._id, name: staff.name, role: staff.role }));
}

function notificationFor(note, recipient, eventType) {
  const broadcast = note.recipientType === "all_supervisors";
  const updated = eventType === "NOTE_UPDATED";
  const title = updated
    ? note.senderRole === "supervisor" ? "Note Updated by Supervisor" : "Note Updated"
    : note.senderRole === "supervisor" ? "New Note from Supervisor" : broadcast ? "New Announcement from Admin" : "New Note from Admin";
  const description = updated
    ? `${note.senderName} has updated the note: "${note.title}".`
    : broadcast
      ? `${note.senderName} has shared a new note with all Supervisors: "${note.title}".`
      : `${note.senderName} has sent you a new note: "${note.title}".`;
  return {
    type: eventType,
    title,
    description,
    category: "note",
    priority: note.priority,
    referenceType: "note",
    referenceId: note._id,
    eventKey: `note:${note._id}:${eventType}:${updated ? note.revision : "created"}:${recipient.staffId}`,
    actorId: note.senderId,
    actorName: note.senderName,
    targetStaffIds: [recipient.staffId],
    metadata: {
      noteId: String(note._id),
      noteCode: note.noteCode,
      noteTitle: note.title,
      preview: note.description.slice(0, 160),
      senderName: note.senderName,
      senderRole: note.senderRole,
      notePriority: note.priority,
      eventType,
    },
  };
}

async function notifyRecipients(note, eventType, session) {
  await Activity.insertMany(note.recipients.map((recipient) => notificationFor(note, recipient, eventType)), { session });
}

async function accessibleNote(id, user, session = null) {
  const query = Note.findOne({ _id: id, ...accessScope(user) });
  if (session) query.session(session);
  const note = await query;
  if (!note) throw new ApiError(404, "This note is no longer available.");
  return note;
}

function dateBounds(query) {
  const bounds = {};
  if (query.from) {
    const from = new Date(`${query.from}T00:00:00.000+05:30`);
    if (Number.isNaN(from.getTime())) throw new ApiError(422, "Invalid start date");
    bounds.$gte = from;
  }
  if (query.to) {
    const to = new Date(`${query.to}T23:59:59.999+05:30`);
    if (Number.isNaN(to.getTime())) throw new ApiError(422, "Invalid end date");
    bounds.$lte = to;
  }
  if (bounds.$gte && bounds.$lte && bounds.$gte > bounds.$lte) throw new ApiError(422, "End date must follow start date");
  return Object.keys(bounds).length ? { createdAt: bounds } : {};
}

function listFilter(user, query = {}) {
  const conditions = [accessScope(user)];
  if (query.tab === "sent") conditions.push(user.role === "admin" ? { senderRole: "admin" } : { senderId: user._id });
  if (query.tab === "received" || query.tab === "unread") conditions.push({ "recipients.staffId": user._id });
  if (query.tab === "unread") conditions.push({ recipients: { $elemMatch: { staffId: user._id, readAt: null } } });
  if (query.priority) conditions.push({ priority: query.priority });
  if (query.readStatus) {
    const readRecipient = { recipients: { $elemMatch: { staffId: user._id, readAt: query.readStatus === "read" ? { $ne: null } : null } } };
    const readSent = query.readStatus === "read" ? { recipients: { $not: { $elemMatch: { readAt: null } } } } : { "recipients.readAt": null };
    if (query.tab === "sent") conditions.push(readSent);
    else if (["received", "unread"].includes(query.tab)) conditions.push(readRecipient);
    else conditions.push({ $or: [readRecipient, { $and: [user.role === "admin" ? { senderRole: "admin" } : { senderId: user._id }, readSent] }] });
  }
  if (query.supervisorId && user.role === "admin") conditions.push({ $or: [{ senderId: query.supervisorId }, { "recipients.staffId": query.supervisorId }] });
  if (query.search) {
    const regex = new RegExp(escapeRegExp(query.search), "i");
    conditions.push({ $or: [
      { noteCode: regex }, { title: regex }, { description: regex }, { senderName: regex },
      user.role === "admin" ? { "recipients.name": regex } : { recipients: { $elemMatch: { staffId: user._id, name: regex } } },
      ...(user.role === "supervisor" ? [{ senderId: user._id, "recipients.name": regex }] : []),
    ] });
  }
  const dates = dateBounds(query);
  if (Object.keys(dates).length) conditions.push(dates);
  return { $and: conditions };
}

export const listNoteRecipients = asyncHandler(async (req, res) => {
  if (req.user.role !== "admin") throw new ApiError(403, "Admin access required");
  const data = await Staff.find({ role: "supervisor", status: "active" }).select("name role").sort({ name: 1 }).lean();
  res.json({ success: true, data });
});

export const noteSummary = asyncHandler(async (req, res) => {
  const base = accessScope(req.user);
  const [total, sent, received, unread] = await Promise.all([
    Note.countDocuments(base),
    Note.countDocuments({ $and: [base, req.user.role === "admin" ? { senderRole: "admin" } : { senderId: req.user._id }] }),
    Note.countDocuments({ $and: [base, { "recipients.staffId": req.user._id }] }),
    Note.countDocuments({ $and: [base, { recipients: { $elemMatch: { staffId: req.user._id, readAt: null } } }] }),
  ]);
  res.json({ success: true, data: { total, sent, received, unread } });
});

export const listNotes = asyncHandler(async (req, res) => {
  const query = req.validated.query;
  if (query.supervisorId && req.user.role !== "admin") throw new ApiError(403, "Supervisor filter is available only to Admin");
  const filter = listFilter(req.user, query);
  const skip = (query.page - 1) * query.limit;
  const [notes, total] = await Promise.all([
    Note.find(filter).sort({ createdAt: query.order === "asc" ? 1 : -1, _id: query.order === "asc" ? 1 : -1 }).skip(skip).limit(query.limit).lean(),
    Note.countDocuments(filter),
  ]);
  res.json({ success: true, data: notes.map((note) => recipientView(note, req.user)), pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) || 1 } });
});

export const getNote = asyncHandler(async (req, res) => {
  const note = await accessibleNote(req.validated.params.id, req.user);
  res.json({ success: true, data: recipientView(note, req.user) });
});

export const createNote = asyncHandler(async (req, res) => {
  const body = req.validated.body;
  if (body.clientRequestId) {
    const existing = await Note.findOne({ clientRequestId: body.clientRequestId, senderId: req.user._id });
    if (existing) return res.status(200).json({ success: true, data: recipientView(existing, req.user) });
  }
  const session = await mongoose.startSession();
  let note;
  try {
    await session.withTransaction(async () => {
      const recipients = await intendedRecipients(body, req.user, session);
      const counter = await Counter.findOneAndUpdate({ key: "note:global" }, { $inc: { seq: 1 } }, { upsert: true, new: true, session });
      [note] = await Note.create([{
        noteCode: `AETP-NOTE-${String(counter.seq).padStart(6, "0")}`,
        title: body.title,
        description: body.description,
        priority: body.priority,
        senderId: req.user._id,
        senderName: req.user.name,
        senderRole: req.user.role,
        recipientType: body.recipientType,
        recipients,
        clientRequestId: body.clientRequestId,
      }], { session });
      await notifyRecipients(note, "NOTE_CREATED", session);
    });
  } catch (error) {
    if (error.code === 11000 && body.clientRequestId) {
      const existing = await Note.findOne({ clientRequestId: body.clientRequestId, senderId: req.user._id });
      if (existing) return res.status(200).json({ success: true, data: recipientView(existing, req.user) });
    }
    throw error;
  } finally {
    await session.endSession();
  }
  res.status(201).json({ success: true, data: recipientView(note, req.user) });
});

export const updateNote = asyncHandler(async (req, res) => {
  const session = await mongoose.startSession();
  let note;
  let changed = false;
  try {
    await session.withTransaction(async () => {
      note = await accessibleNote(req.validated.params.id, req.user, session);
      if (!isSender(note, req.user)) throw new ApiError(403, "Only the sender can edit this note");
      const body = req.validated.body;
      changed = note.title !== body.title || note.description !== body.description || note.priority !== body.priority;
      if (!changed) return;
      note.title = body.title;
      note.description = body.description;
      note.priority = body.priority;
      note.revision += 1;
      note.recipients.forEach((recipient) => { recipient.readAt = null; });
      await note.save({ session });
      await notifyRecipients(note, "NOTE_UPDATED", session);
    });
  } finally {
    await session.endSession();
  }
  res.json({ success: true, data: recipientView(note, req.user), changed });
});

export const deleteNote = asyncHandler(async (req, res) => {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const note = await accessibleNote(req.validated.params.id, req.user, session);
      if (!isSender(note, req.user)) throw new ApiError(403, "Only the sender can delete this note");
      await Activity.deleteMany({ referenceType: "note", referenceId: note._id }).session(session);
      await Note.deleteOne({ _id: note._id }).session(session);
    });
  } finally {
    await session.endSession();
  }
  res.json({ success: true, data: { id: req.validated.params.id } });
});

export const setNoteRead = asyncHandler(async (req, res) => {
  const session = await mongoose.startSession();
  let note;
  try {
    await session.withTransaction(async () => {
      note = await accessibleNote(req.validated.params.id, req.user, session);
      if (!isRecipient(note, req.user)) throw new ApiError(403, "Only a recipient can change this read status");
      const recipient = note.recipients.find((item) => sameId(item.staffId, req.user._id));
      if (!recipient.readAt) {
        await Note.updateOne(
          { _id: note._id, "recipients.staffId": req.user._id },
          { $set: { "recipients.$.readAt": new Date() } },
          { session, timestamps: false }
        );
      }
      await Activity.updateMany(
        { referenceType: "note", referenceId: note._id, targetStaffIds: req.user._id },
        { $addToSet: { readBy: req.user._id } },
        { session }
      );
      note = await accessibleNote(req.validated.params.id, req.user, session);
    });
  } finally {
    await session.endSession();
  }
  res.json({ success: true, data: recipientView(note, req.user) });
});
