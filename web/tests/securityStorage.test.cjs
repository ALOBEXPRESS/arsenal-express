const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { PGlite } = require('@electric-sql/pglite')
const ts = require('typescript')

test('storage authorization and quota are enforced across creator and project uploads', async () => {
  const db = new PGlite()
  const owner = '00000000-0000-0000-0000-000000000001'
  const other = '00000000-0000-0000-0000-000000000002'
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
      create function storage.foldername(name text) returns text[] language sql as $$select string_to_array(name,'/')$$;
      create table auth.users(id uuid primary key);
      create table projects(id uuid primary key,user_id uuid);
      create table assets(id uuid primary key);
      create table storage.buckets(id text,public boolean);
      create table storage.objects(bucket_id text,name text,owner_id text);
      alter table storage.objects enable row level security;
      grant usage on schema storage, auth to authenticated;
      grant select,delete on storage.objects to authenticated;
      create type feature_name as enum ('tiktok_scheduler','syncexpress');
      create table admin_users(user_id uuid);
      create table feature_permissions(user_id uuid,feature feature_name,granted_by uuid,expires_at timestamptz,notes text);
      create table feature_access_requests(id uuid, user_id uuid, feature feature_name, status text, reviewed_at timestamptz,reviewed_by uuid,admin_notes text);
      create table tiktok_accounts(id uuid);
      create table tiktok_posts(video_url text);
      create function is_system_admin() returns boolean language sql as $$select auth.uid()='${owner}'$$;
      create function is_admin(p_user_id uuid) returns boolean language sql as $$select false$$;
      create function has_feature_access(uuid,feature_name) returns boolean language sql as $$select false$$;
      insert into auth.users values ('${owner}'),('${other}');
      insert into projects values ('${owner}','${owner}');
      insert into storage.buckets values('tiktok-videos',true);
      insert into feature_access_requests values ('${other}','${other}','tiktok_scheduler','pending');
      grant all on feature_permissions,feature_access_requests,admin_users,tiktok_accounts,tiktok_posts to authenticated;`)
    for (const name of ['20261102_r2_storage_ledger','20261102_r2_storage_usage','20261229_access_hardening','20261229_creator_quota']) {
      await db.exec(readFileSync(join(__dirname, '../supabase/migrations', name + '.sql'), 'utf8'))
    }
    await db.exec(`insert into storage.objects values ('media','shared','${owner}'),('media','other','${other}');
      set test.uid='${other}'; set role authenticated;`)
    assert.deepEqual((await db.query('select name from storage.objects')).rows, [{ name: 'other' }])
    assert.equal((await db.query("delete from storage.objects where name='shared'")).affectedRows, 0)
    assert.equal((await db.query('select is_admin($1) as admin',[owner])).rows[0].admin, false)
    await assert.rejects(db.query('insert into feature_permissions(user_id) values ($1)',[other]), /permission denied/)
    await assert.rejects(db.query('select reserve_creator_storage($1,$2,1,null)',[other,'a']), /permission denied/)
    await db.exec('reset role; set role service_role')
    await db.query('select approve_feature_request($1,$2,null,null)',[other,owner])
    await assert.rejects(db.query('select approve_feature_request($1,$2,null,null)',[other,owner]))
    await db.query('select reserve_media_storage($1,$1,100000000)',[owner])
    await db.query('select reserve_creator_storage($1,$2,300000000,$3)',[owner,'new',JSON.stringify([{id:'legacy',size:100000000}])])
    await assert.rejects(db.query('select reserve_creator_storage($1,$2,1,null)',[owner,'next']), /Limite/)
    await assert.rejects(db.query('select reserve_media_storage($1,$1,1)',[owner]), /limite/)
    assert.equal(Number((await db.query('select media_storage_usage($1) as usage',[owner])).rows[0].usage.used),500000000)
  } finally { await db.close() }
})

test('upload authorization is bound to the account and the original destination and size', async () => {
  const source = readFileSync(join(__dirname,'../lib/tiktokUpload.ts'),'utf8')
  const api = {}
  const output = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  new Function('exports','require','process',output)(api, name => name === 'server-only' ? {} : require(name), {env:{POSTZEN_API_KEY:'test-only'}})
  const upload = {url:'https://example.com/video',userId:'owner',size:3,contentType:'video/mp4'}
  const ticket = api.authorizeUpload(upload)
  assert.equal(api.readUpload(ticket,'owner').url,upload.url)
  assert.equal(api.readUpload(ticket,'other'),null)
  const [payload, mac] = ticket.split('.')
  const modified = Buffer.from(JSON.stringify({...JSON.parse(Buffer.from(payload,'base64url')),url:'https://example.org/'})).toString('base64url')
  assert.equal(api.readUpload(modified+'.'+mac,'owner'),null)
  for (const length of [2,4]) {
    const body = new Blob([new Uint8Array(length)]).stream()
    await assert.rejects(new Response(api.exactSizeStream(body,3)).arrayBuffer())
  }
  assert.equal((await new Response(api.exactSizeStream(new Blob(['abc']).stream(),3)).text()),'abc')
})
