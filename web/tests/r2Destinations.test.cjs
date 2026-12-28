const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { PGlite } = require('@electric-sql/pglite')

test('reservations keep their bucket through switching, credential rotation and legacy import', async () => {
  const db = new PGlite()
  const migrate = name => db.exec(readFileSync(join(__dirname, '../supabase/migrations', name + '.sql'), 'utf8'))
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema vault;
      create function auth.uid() returns uuid language sql as $$select null::uuid$$;
      create table auth.users(id uuid primary key default gen_random_uuid(), email text);
      create table public.projects(id uuid primary key default gen_random_uuid(),user_id uuid);
      create table public.assets(id uuid primary key);
      create table vault.secrets(id uuid primary key default gen_random_uuid(),secret text);
      create view vault.decrypted_secrets as select id,secret as decrypted_secret from vault.secrets;
      create function vault.create_secret(s text) returns uuid language sql as $$insert into vault.secrets(secret) values(s) returning id$$;
      create function vault.update_secret(i uuid,s text) returns void language sql as $$update vault.secrets set secret=s where id=i$$;`)
    await migrate('20261102_r2_storage_ledger')
    await migrate('20261102_r2_storage_usage')
    const owner = (await one("insert into auth.users(email) values('empresaalob@gmail.com') returning id")).id
    const project = (await one('insert into projects(user_id) values($1) returning id', [owner])).id
    const reserve = name => one('select * from ' + name + '($1,$2,1)', [owner, project])
    const old = await reserve('reserve_media_storage')
    await db.query('insert into media_storage_user_limits values ($1,8000000000)', [owner])
    await migrate('20261228_r2_destinations')
    assert.equal(Number((await one('select limit_bytes from media_storage_user_limits')).limit_bytes), 16e9)
    await db.exec('set role service_role')
    const save = (bucket, secret, legacy = false) => db.query('select save_r2_destination($1,$2,$1,$3,$4)',
      [bucket, 'a'.repeat(32), JSON.stringify({ secretAccessKey: secret }), legacy])
    const read = async id => (await one('select read_r2_destination($1) as config', [id])).config
    assert.equal(await read(null), null)
    await save('original', 'first', true)
    await save('second', 'other')
    const dest = await one("select id from r2_destinations where bucket='second'")
    await db.query('insert into project_r2_destinations values ($1,$2)', [project, dest.id])
    const uploading = await reserve('reserve_project_media')
    await db.query('delete from project_r2_destinations where project_id=$1', [project])
    assert.equal((await reserve('reserve_project_media')).destination_id, null)
    assert.equal(uploading.destination_id, dest.id)
    await save('second', 'rotated')
    assert.equal((await read(uploading.destination_id)).secretAccessKey, 'rotated')
    assert.equal((await read((await one('select destination_id from media_storage_reservations where id=$1',[old.id])).destination_id)).bucket, 'original')
    await db.exec('reset role; set role authenticated')
    await assert.rejects(read(dest.id), /permission denied/)
    await assert.rejects(db.query('select * from r2_destinations'), /permission denied/)
  } finally { await db.close() }
})
