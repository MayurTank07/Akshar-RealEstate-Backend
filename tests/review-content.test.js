import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { legacyTestimonials } from '../src/config/legacyTestimonials.js';
const uri = new URL(process.env.AKSHAR_TEST_MONGODB_URI || 'mongodb://127.0.0.1:27029/test');
if (uri.protocol !== 'mongodb:' || !['127.0.0.1','localhost','[::1]'].includes(uri.hostname)) throw Error('Use an isolated local MongoDB');
const dbName = `akshar_reviews_test_${process.pid}_${Date.now()}`;
uri.pathname = '/' + dbName;
Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: uri.toString(), JWT_SECRET: 'local-review-tests-only-secret' });
let server, base, SiteContent, admin, supervisor;
const token = staff => jwt.sign({ sub: String(staff._id), role: staff.role, kind: 'staff', version: 0 }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
async function request(path, staff, value) {
  const response = await fetch(base + path, { method: value ? 'PUT' : 'GET', headers: { 'Content-Type':'application/json', ...(staff ? { Authorization: `Bearer ${token(staff)}` } : {}) }, ...(value ? { body: JSON.stringify({ value }) } : {}) });
  return { status: response.status, body: await response.json(), headers: response.headers };
}
before(async () => {
  const { Staff } = await import('../src/models/Staff.js');
  ({ SiteContent } = await import('../src/models/SiteContent.js'));
  const { default: app } = await import('../src/app.js');
  await mongoose.connect(uri.toString());
  [admin, supervisor] = await Staff.create(['admin','supervisor'].map(role => ({ name: role, role, email: `${role}@example.test`, status:'active', passwordHash:'unused' })));
  await SiteContent.create({ key:'homeSectionsContent', section:'Home Sections', label:'Home Sections', type:'json', value:{ testimonials:legacyTestimonials } });
  server = app.listen(0,'127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
let content;
test('untouched starter reviews migrate to the verified snapshot once', async () => {
  const result = await request('/public/content');
  assert.equal(result.status,200);
  assert.equal(result.headers.get('cache-control'),'no-store');
  content = result.body.data.find(item => item.key === 'homeSectionsContent');
  assert.equal(content.value.testimonials.items.length,17);
  assert.equal(content.value.testimonials.items[0].name,'Jatin Patel');
  assert.equal(content.value.testimonials.totalReviews,17);
});
test('only admins can edit; additions, edits, hidden state and summary reach the public API', async () => {
  const value = structuredClone(content.value);
  value.testimonials.items[0].text = 'Updated test excerpt';
  value.testimonials.items[1].enabled = false;
  value.testimonials.items.push({ id:'test-new',name:'Local Test Customer',text:'Feedback supplied for local test only',source:'customer',rating:4,enabled:true });
  value.testimonials.rating = 4.8;
  value.testimonials.title = 'Updated review heading';
  assert.equal((await request(`/admin/content/${content._id}`,null,value)).status,401);
  assert.equal((await request(`/admin/content/${content._id}`,supervisor,value)).status,403);
  assert.equal((await request(`/admin/content/${content._id}`,admin,value)).status,200);
  const fetched = (await request('/public/content')).body.data.find(item => item.key === content.key);
  assert.deepEqual(fetched.value.testimonials,value.testimonials);
  content = fetched;
});
test('invalid ratings, source links and dates cannot replace saved content', async () => {
  for (const patch of [{ rating:6 }, { profileUrl:'javascript:alert(1)' }, { profileUrl:'https://google.com.evil.test/review' }, { checkedAt:'2026-02-30' }, { items:[{ name:'Missing source',rating:5,source:'google' }] }]) {
    const value = structuredClone(content.value);
    Object.assign(value.testimonials,patch);
    const result = await request(`/admin/content/${content._id}`,admin,value);
    assert.equal(result.status,422,JSON.stringify(result.body));
  }
  assert.deepEqual((await SiteContent.findById(content._id)).value.testimonials,content.value.testimonials);
});
test('delete-all and hide-section persist without defaults resurrecting deleted reviews', async () => {
  const value = structuredClone(content.value);
  value.testimonials.items = [];
  value.testimonials.enabled = false;
  assert.equal((await request(`/admin/content/${content._id}`,admin,value)).status,200);
  const fetched = (await request('/public/content')).body.data.find(item => item.key === content.key);
  assert.deepEqual(fetched.value.testimonials.items,[]);
  assert.equal(fetched.value.testimonials.enabled,false);
});
test('customised legacy content is preserved instead of replaced by seed reviews', async () => {
  const custom = structuredClone(legacyTestimonials);
  custom.items[0].text = 'Real custom feedback already saved';
  await SiteContent.updateOne({ _id:content._id }, { $set:{value:{testimonials:custom}} });
  const fetched = (await request('/public/content')).body.data.find(item => item.key === content.key);
  assert.equal(fetched.value.testimonials.items.length,6);
  assert.equal(fetched.value.testimonials.items[0].text,'Real custom feedback already saved');
});
