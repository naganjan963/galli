// EXAMPLE café check-ins, so an empty prototype still shows how a busy café feels.
// Every name, company and topic here is invented. They're always labelled EXAMPLE in the app,
// and in live mode they disappear from an area once enough real people check in.
// Companies are deliberately fictional so no one mistakes them for real employers.

import { LOCALS } from './humans.js';

const FIRST_F = ['Ananya', 'Sneha', 'Divya', 'Meera', 'Ayesha', 'Pooja', 'Tanvi', 'Lakshmi', 'Ishita', 'Neha', 'Farah', 'Shreya', 'Kavya', 'Nandini', 'Riya', 'Sana'];
const FIRST_M = ['Rohit', 'Kiran', 'Arvind', 'Sandeep', 'Manoj', 'Harsha', 'Aditya', 'Nikhil', 'Rahul', 'Vikram', 'Abdul', 'Suresh', 'Karthik', 'Deepak', 'Joseph', 'Omar'];
const LAST = ['Rao', 'Iyer', 'Nair', 'Reddy', 'Gowda', 'Shetty', 'Menon', 'Kulkarni', 'Sharma', 'Khan', 'Das', 'Joshi', 'Patil', 'Thomas', 'Jain', 'Bhat'];
const ROLES = ['Product Designer', 'Backend Engineer', 'Founder', 'Data Scientist', 'Android Developer', 'Product Manager', 'ML Engineer', 'Frontend Engineer',
  'UX Researcher', 'DevOps Engineer', 'Growth Marketer', 'Content Designer', 'iOS Developer', 'Solutions Architect', 'Brand Designer', 'Indie Hacker'];
const COMPANIES = ['Kadamba Labs', 'Pebble Pay', 'Neem Health', 'Filterkaapi AI', 'Tandoor Logistics', 'Saaru Studio', 'Mango Ledger', 'Bylane Maps',
  'Hoysala Robotics', 'Chakra Cloud', 'Jalebi Games', 'Monsoon Climate', 'Idli Infra', 'Rangoli Design Co', 'Freelance', 'Stealth startup'];
const TOPICS = [
  'Arguing whether AI agents need long-term memory', 'Building a UPI app for kirana stores', 'Kannada speech-to-text that actually works',
  'Why every SaaS dashboard looks the same', 'Hiring our first designer', 'Shipping v1 today, come test it', 'Postgres vs everything else',
  'Can we fix Bengaluru traffic with data?', 'Pitch deck feedback welcome', 'Learning Rust, send help', 'Designing for 2G networks',
  'Is there a market for monsoon-proof delivery?', 'Open-source maintainers unite', 'Figma to code in one afternoon', 'Rethinking job boards',
  'Need a co-founder who loves hardware', 'Running a 30-day build challenge', 'LLM evals are harder than they look', 'Startup accounting is chaos',
  'Swapping notes on fundraising in 2026'
];
const EMOJI = ['💻', '☕', '🚀', '🎨', '🧪', '📊', '🛠️', '🗣️', '📱', '✍️'];

function rng(seed) { let s = 0; for (const c of String(seed)) s = (s * 31 + c.charCodeAt(0)) >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const pick = (r, a) => a[Math.floor(r() * a.length)];

/** Example people working from the given cafés. cafes: [{id, n}] sorted by how central they are. */
export function exampleCheckins(areaId, cafes) {
  const out = [];
  const hourSeed = new Date().toISOString().slice(0, 13); // the crowd shifts every hour, like a real café
  cafes.slice(0, 9).forEach((cafe, ci) => {
    const r = rng(areaId + cafe.id + hourSeed);
    const n = ci < 2 ? 4 + Math.floor(r() * 4) : Math.floor(r() * 5); // a couple of busy cafés, some quiet ones
    const tableTopic = pick(r, TOPICS);
    for (let i = 0; i < n; i++) {
      const female = r() < 0.45;
      const first = pick(r, female ? FIRST_F : FIRST_M);
      const company = pick(r, COMPANIES);
      out.push({
        user_id: `ex-${areaId}-${cafe.id}-${i}`,
        cafe_id: cafe.id, cafe_name: cafe.n,
        topic: i < 2 ? tableTopic : (r() < 0.5 ? pick(r, TOPICS) : null),
        open_to_chat: r() < 0.75,
        ends_at: new Date(Date.now() + (0.5 + r() * 4) * 3600e3).toISOString(),
        example: true,
        profile: {
          id: `ex-${areaId}-${cafe.id}-${i}`, name: `${first} ${pick(r, LAST)[0]}.`, role: pick(r, ROLES), company,
          note: null, emoji: pick(r, EMOJI), open_to_work: r() < 0.12, avatar: pick(r, LOCALS[female ? 'f' : 'm'])
        }
      });
    }
  });
  return out;
}

/** Example people heading to a few of the example cafés, so the "on the way" list isn't empty in a demo. */
export function exampleComing(areaId, cafes) {
  const out = [];
  const slot = new Date().toISOString().slice(0, 15); // changes every 10 minutes
  cafes.slice(0, 6).forEach((cafe, ci) => {
    const r = rng('coming' + areaId + cafe.id + slot);
    const n = ci < 2 ? 1 + Math.floor(r() * 2) : (r() < 0.35 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const female = r() < 0.45, eta = [5, 10, 15, 20, 30][Math.floor(r() * 5)];
      const id = `ex-coming-${areaId}-${cafe.id}-${i}`;
      out.push({
        user_id: id, cafe_id: cafe.id, cafe_name: cafe.n, eta_min: eta, example: true,
        started_at: new Date(Date.now() - r() * eta * 0.7 * 60e3).toISOString(),
        profile: { id, name: `${pick(r, female ? FIRST_F : FIRST_M)} ${pick(r, LAST)[0]}.`, role: pick(r, ROLES), company: pick(r, COMPANIES), avatar: pick(r, LOCALS[female ? 'f' : 'm']) }
      });
    }
  });
  return out;
}

/** One example person walking over to a café right now (the street spawns these now and then). */
export function exampleVisitor(areaId, cafe, n) {
  const r = rng('visit' + areaId + cafe.id + n + new Date().toISOString().slice(0, 13));
  const female = r() < 0.45, id = `ex-visit-${areaId}-${cafe.id}-${n}`;
  return {
    user_id: id, cafe_id: cafe.id, cafe_name: cafe.n, eta_min: 5, example: true, visitor: true, started_at: new Date().toISOString(),
    profile: { id, name: `${pick(r, female ? FIRST_F : FIRST_M)} ${pick(r, LAST)[0]}.`, role: pick(r, ROLES), company: pick(r, COMPANIES), avatar: pick(r, LOCALS[female ? 'f' : 'm']) }
  };
}
