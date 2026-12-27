import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import nodemailer from 'nodemailer';
import jwt from 'jsonwebtoken';
import { uniqueEmailRecipients } from '../src/services/enquiryRecipients.js';

const uri = new URL(process.env.AKSHAR_TEST_MONGODB_URI || 'mongodb://127.0.0.1:27029/test');
if (uri.protocol !== 'mongodb:' || !['localhost', '127.0.0.1', '[::1]'].includes(uri.hostname)) throw Error('Only isolated local MongoDB is allowed');
const dbName = `akshar_email_test_${process.pid}_${Date.now()}`;
uri.pathname = '/' + dbName;
Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri.toString(), JWT_SECRET: 'local-test-only-secret-not-a-production-key', SMTP_HOST: 'smtp.example.test', SMTP_USER: 'office@example.test', SMTP_APP_PASSWORD: 'test-only', ENQUIRY_FALLBACK_EMAIL: 'office@example.test' });
const messages = [];
let rejectAddress = '';
nodemailer.createTransport = () => ({ sendMail: async mail => {
  messages.push(mail);
  if (mail.to === rejectAddress) throw Object.assign(Error('Do not expose this detail'), { code: 'EENVELOPE' });
  return { accepted: [mail.to], rejected: [] };
} });
let server, base, Staff, Property, Enquiry, admin, uploader, supervisor, outsider, property;
async function request(path, staff, body) {
  const token = staff ? jwt.sign({ sub: String(staff._id), role: staff.role, kind: 'staff', version: 0 }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' }) : '';
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json() };
}
before(async () => {
  ({ Staff } = await import('../src/models/Staff.js'));
  ({ Property } = await import('../src/models/Property.js'));
  ({ Enquiry } = await import('../src/models/Enquiry.js'));
  const { default: app } = await import('../src/app.js');
  await mongoose.connect(uri.toString());
  [admin, uploader, supervisor, outsider] = await Staff.create(['admin', 'uploader', 'supervisor', 'outsider'].map((name, i) => ({ name, email: `${name}@example.test`, role: i ? 'supervisor' : 'admin', status: 'active', passwordHash: 'unused' })));
  property = await Property.create({ title: 'Demo office', location: 'Ahmedabad', type: 'Office', price: '25000', image: 'https://example.test/office.jpg', propertyCode: 'AETP-TEST-0001', slug: 'demo-office', createdBy: uploader._id, assignedTo: supervisor._id, assignedSupervisor: supervisor._id });
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('staff mailboxes are deduplicated and disabled accounts excluded', () => {
  const recipients = uniqueEmailRecipients([{ email: 'A@example.test', status: 'active', role: 'supervisor' }, { email: 'a@example.test', status: 'active', role: 'admin' }, { email: 'disabled@example.test', status: 'disabled' }], 'a@example.test');
  assert.equal(recipients.length, 1);
  assert.equal(recipients[0].role, 'admin');
});

test('new enquiry alerts all three roles, confirms customer, and scopes dashboard access', async () => {
  messages.length = 0;
  const response = await request('/public/enquiries', null, { name: 'Test Buyer', phone: '9999999999', email: 'buyer@example.test', propertyId: String(property._id), source: 'property-detail' });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  assert.equal(messages.length, 5);
  assert.deepEqual(new Set(messages.map(m => m.to)), new Set(['admin@example.test', 'uploader@example.test', 'supervisor@example.test', 'office@example.test', 'buyer@example.test']));
  const id = response.body.data._id;
  const uploaderMail = messages.find(m => m.to === uploader.email);
  assert.match(uploaderMail.text, new RegExp(`/supervisor/enquiries\\?enquiryId=${id}`));
  assert.match(uploaderMail.text, /AETP-TEST-0001/);
  assert.match(uploaderMail.text, /9999999999/);
  const thankYou = messages.find(m => m.to === 'buyer@example.test');
  assert.match(thankYou.text, /Thank you for your enquiry/);
  assert.doesNotMatch(thankYou.text, /enquiryId|admin@example/);
  assert.equal(response.body.data.emailNotification, undefined);
  assert.equal(response.body.data.notificationStaffIds, undefined);
  for (const person of [admin, uploader, supervisor]) {
    const list = await request(`/admin/enquiries?enquiryId=${id}`, person);
    assert.equal(list.status, 200);
    assert.equal(list.body.data.length, 1);
    const alerts = await request('/admin/notifications', person);
    assert.ok(alerts.body.data.notifications.some(n => n.referenceId === id));
  }
  const other = await request(`/admin/enquiries?enquiryId=${id}`, outsider);
  assert.equal(other.body.data.length, 0);
});

test('email failure is recorded while the enquiry and other recipients succeed', async () => {
  rejectAddress = supervisor.email;
  messages.length = 0;
  const r = await request('/public/enquiries', null, { name: 'Another Buyer', phone: '9999999998', propertyId: String(property._id) });
  assert.equal(r.status, 201);
  const saved = await Enquiry.findById(r.body.data._id);
  assert.equal(saved.emailNotification.status, 'failed');
  assert.equal(saved.emailNotification.deliveries.filter(d => d.status === 'sent').length, 3);
  assert.equal(saved.customerEmailNotification.failureReason, 'customer_email_missing');
  rejectAddress = '';
});

test('general enquiries notify admins and acknowledge the customer without a property', async () => {
  messages.length = 0;
  const r = await request('/public/enquiries', null, { name: 'General Buyer', phone: '9999999997', email: 'general@example.test', preferredLocation: 'Ahmedabad' });
  assert.equal(r.status, 201);
  assert.deepEqual(new Set(messages.map(m => m.to)), new Set(['admin@example.test', 'office@example.test', 'general@example.test']));
});

test('missing SMTP produces explicit skipped results without sending', async () => {
  const { sendPropertyEnquiryEmail } = await import('../src/services/emailService.js');
  const result = await sendPropertyEnquiryEmail({ enquiry: { name: '<script>Buyer</script>', email: 'buyer@example.test' }, staff: [admin.toObject()] }, { configured: false, sendMail: () => { throw Error('must not send'); } });
  assert.equal(result.status, 'skipped');
  assert.equal(result.customerNotification.failureReason, 'smtp_not_configured');
});
