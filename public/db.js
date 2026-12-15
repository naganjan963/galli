// Data layer: Supabase when config.js has a project, otherwise demo mode (this browser only).
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const FIELDS = 'id,name,role,company,note,emoji,open_to_work,linkedin,x_handle,avatar,area,x,z,updated_at';
const LOCAL = 'galli.me';

function clean(p) {
  const t = (v, n) => (String(v ?? '').trim().slice(0, n) || null);
  let linkedin = t(p.linkedin, 200);
  if (linkedin && !/^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(linkedin)) linkedin = /^([a-z]+\.)?linkedin\.com\//i.test(linkedin) ? 'https://' + linkedin : null;
  let x = t(p.x_handle, 16); if (x) x = x.replace(/^@/, ''); if (x && !/^[A-Za-z0-9_]{1,15}$/.test(x)) x = null;
  return {
    name: t(p.name, 40), role: t(p.role, 50), company: t(p.company, 50), note: t(p.note, 60), emoji: t(p.emoji, 8),
    open_to_work: !!p.open_to_work, linkedin, x_handle: x, avatar: /^[fm]\d{1,2}$/.test(p.avatar) ? p.avatar : 'm1',
    area: p.area, x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10
  };
}

async function supabaseBackend() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });
  let user = (await sb.auth.getSession()).data.session?.user || null;
  const authCbs = [];
  sb.auth.onAuthStateChange((_e, s) => { const u = s?.user || null; if (u?.id !== user?.id) { user = u; authCbs.forEach(cb => cb(user)); } });
  const redirectTo = location.origin + location.pathname;
  let channel = null;
  return {
    mode: 'supabase',
    user: () => user,
    onAuth: cb => authCbs.push(cb),
    async signInEmail(email) { const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo } }); if (error) throw error; },
    async signInGoogle() { const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } }); if (error) throw error; },
    // LinkedIn's own sign-in (OpenID Connect): the person chooses to share their name and photo with us.
    async signInLinkedIn() { const { error } = await sb.auth.signInWithOAuth({ provider: 'linkedin_oidc', options: { redirectTo } }); if (error) throw error; },
    /** What the sign-in provider told us about this person, to pre-fill their profile. */
    identity() { const m = user?.user_metadata || {}; return { name: m.full_name || m.name || '', picture: m.picture || m.avatar_url || '' }; },
    async signOut() { await sb.auth.signOut(); },
    async listProfiles(area) {
      const { data, error } = await sb.from('profiles').select(FIELDS).eq('area', area).order('updated_at', { ascending: false }).limit(500);
      if (error) throw error; return data;
    },
    async myProfile() {
      if (!user) return null;
      const { data, error } = await sb.from('profiles').select(FIELDS).eq('id', user.id).maybeSingle();
      if (error) throw error; return data;
    },
    async saveProfile(p) {
      if (!user) throw new Error('Log in first.');
      const { data, error } = await sb.from('profiles').upsert({ id: user.id, ...clean(p) }).select(FIELDS).single();
      if (error) throw error; return data;
    },
    async deleteProfile() { if (user) { const { error } = await sb.from('profiles').delete().eq('id', user.id); if (error) throw error; } },
    async wave(toId) {
      if (!user) throw new Error('Log in to say hi.');
      const { error } = await sb.from('waves').insert({ from_id: user.id, to_id: toId });
      if (error) throw new Error(/row-level|policy/i.test(error.message) ? 'You already waved. Try again in a minute.' : error.message);
    },
    async listCheckins(area) {
      const { data, error } = await sb.from('checkins')
        .select('user_id,cafe_id,cafe_name,topic,open_to_chat,ends_at,profile:profiles!inner(' + FIELDS + ')')
        .eq('area', area).gt('ends_at', new Date().toISOString()).limit(1000);
      if (error) throw error; return data;
    },
    async checkIn(c) {
      if (!user) throw new Error('Log in first.');
      const ends = new Date(Date.now() + Math.min(10, Math.max(0.5, c.hours)) * 3600e3).toISOString();
      const row = { user_id: user.id, area: c.area, cafe_id: c.cafe_id, cafe_name: String(c.cafe_name).slice(0, 80),
        topic: String(c.topic || '').trim().slice(0, 80) || null, open_to_chat: !!c.open_to_chat, ends_at: ends };
      const { error } = await sb.from('checkins').upsert(row); if (error) throw error; return row;
    },
    async checkOut() { if (user) { const { error } = await sb.from('checkins').delete().eq('user_id', user.id); if (error) throw error; } },
    async listComing(area) {
      const { data, error } = await sb.from('on_the_way')
        .select('user_id,cafe_id,cafe_name,eta_min,started_at,ends_at,profile:profiles!inner(' + FIELDS + ')')
        .eq('area', area).gt('ends_at', new Date().toISOString()).limit(1000);
      if (error) throw error; return data;
    },
    async comingTo(c) {
      if (!user) throw new Error('Log in first.');
      const row = { user_id: user.id, area: c.area, cafe_id: c.cafe_id, cafe_name: String(c.cafe_name).slice(0, 80),
        eta_min: Math.min(30, Math.max(5, Math.round(c.eta))), ends_at: new Date().toISOString() }; // the server sets the real times
      const { error } = await sb.from('on_the_way').upsert(row); if (error) throw error; return row;
    },
    async notComing() { if (user) { const { error } = await sb.from('on_the_way').delete().eq('user_id', user.id); if (error) throw error; } },
    subscribe(area, { onProfile, onRemove, onWave, onCheckins }) {
      if (channel) sb.removeChannel(channel);
      channel = sb.channel('area-' + area)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'checkins' }, () => onCheckins?.())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'on_the_way' }, () => onCheckins?.())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, ({ eventType, new: n, old }) => {
          if (eventType === 'DELETE') onRemove(old.id);
          else if (n.area === area) onProfile(n); else onRemove(n.id);
        });
      if (user) channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'waves', filter: `to_id=eq.${user.id}` }, async ({ new: w }) => {
        const { data } = await sb.from('profiles').select('name').eq('id', w.from_id).maybeSingle();
        onWave(data?.name || 'Someone');
      });
      channel.subscribe();
    }
  };
}

function demoBackend() {
  const read = () => { try { return JSON.parse(localStorage.getItem(LOCAL) || 'null'); } catch { return null; } };
  return {
    mode: 'demo',
    user: () => ({ id: 'me' }),
    onAuth() {},
    async signInEmail() { throw new Error('Login needs Supabase. See SUPABASE_SETUP.md.'); },
    async signInGoogle() { throw new Error('Login needs Supabase. See SUPABASE_SETUP.md.'); },
    async signInLinkedIn() { throw new Error('Login needs Supabase. See SUPABASE_SETUP.md.'); },
    identity() { return { name: '', picture: '' }; },
    async signOut() {},
    async listProfiles(area) { const me = read(); return me && me.area === area ? [me] : []; },
    async myProfile() { return read(); },
    async saveProfile(p) { const row = { id: 'me', ...clean(p), updated_at: new Date().toISOString() }; localStorage.setItem(LOCAL, JSON.stringify(row)); return row; },
    async deleteProfile() { localStorage.removeItem(LOCAL); },
    async wave() {},
    async listCheckins(area) {
      const c = (() => { try { return JSON.parse(localStorage.getItem('galli.checkin') || 'null'); } catch { return null; } })();
      const me = read();
      return c && me && c.area === area && new Date(c.ends_at) > new Date() ? [{ ...c, user_id: 'me', profile: me }] : [];
    },
    async checkIn(c) {
      if (!read()) throw new Error('Put yourself on the map first.');
      const row = { area: c.area, cafe_id: c.cafe_id, cafe_name: c.cafe_name, topic: String(c.topic || '').trim().slice(0, 80) || null,
        open_to_chat: !!c.open_to_chat, ends_at: new Date(Date.now() + c.hours * 3600e3).toISOString() };
      localStorage.setItem('galli.checkin', JSON.stringify(row)); localStorage.removeItem('galli.coming'); return row; // checking in = arrived
    },
    async checkOut() { localStorage.removeItem('galli.checkin'); },
    async listComing(area) {
      const c = (() => { try { return JSON.parse(localStorage.getItem('galli.coming') || 'null'); } catch { return null; } })();
      const me = read();
      return c && me && c.area === area && new Date(c.ends_at) > new Date() ? [{ ...c, user_id: 'me', profile: me }] : [];
    },
    async comingTo(c) {
      if (!read()) throw new Error('Put yourself on the map first.');
      const eta = Math.min(30, Math.max(5, Math.round(c.eta)));
      const row = { area: c.area, cafe_id: c.cafe_id, cafe_name: c.cafe_name, eta_min: eta, started_at: new Date().toISOString(),
        ends_at: new Date(Date.now() + (eta + 15) * 60e3).toISOString() };
      localStorage.setItem('galli.coming', JSON.stringify(row)); return row;
    },
    async notComing() { localStorage.removeItem('galli.coming'); },
    subscribe() {}
  };
}

export async function connect() {
  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    try { return await supabaseBackend(); }
    catch (e) { console.warn('[galli] Supabase unavailable, using demo mode:', e); }
  }
  return demoBackend();
}
