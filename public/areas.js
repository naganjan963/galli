// Areas you can walk, and a starter crowd for each.
// The starter people are made up ("example" profiles). They show up in demo mode, and in live
// mode only while an area has fewer than SHOW_EXAMPLES_BELOW real people.
// `near` is a real place in that area's map data; the person stands on the street outside it.
// Avatars: f1–f5 women, m1–m5 men (see public/humans).

export const SHOW_EXAMPLES_BELOW = 6;

export const AREAS = [
  { id: 'aecs', name: 'AECS Layout', city: 'Bengaluru', spawn: 'Spice Garden', blurb: 'Kundalahalli, Spice Garden, the 60 Feet Road food stretch' },
  { id: 'marathahalli', name: 'Marathahalli', city: 'Bengaluru', spawn: 'Long Boat Brewing Co.', blurb: 'Outer Ring Road, the bridge, Varthur Road' },
  { id: 'brookefield', name: 'Brookefield', city: 'Bengaluru', spawn: 'Blue Tokai Coffee Roasters', blurb: 'Brookfield Mall, ITPL Road side, Kundalahalli' },
  { id: 'whitefield', name: 'Whitefield', city: 'Bengaluru', spawn: 'The Brewseum', blurb: 'Whitefield Main Road, ECC Road, Hope Farm side' },
  { id: 'indiranagar', name: 'Indiranagar', city: 'Bengaluru', spawn: 'Toit', blurb: '100 Feet Road, 12th Main' }
];

const P = (name, role, company, near, note, emoji, avatar, extra = {}) => ({ name, role, company, near, note, emoji, avatar, ...extra });

export const EXAMPLES = {
  aecs: [
    P('Sneha Kulkarni', 'Product Designer', 'Fintech', 'The Filter Coffee', 'Up for a design crit over filter coffee', '🎨', 'f1'),
    P('Rohit Varma', 'Backend Engineer', 'Logistics startup', 'Starbucks', 'Hiring two Go engineers', '🧑‍💻', 'm1'),
    P('Ayesha Siddiqui', 'Founder', 'Pre-seed, HR tech', 'Spice Garden', 'Looking for a technical co-founder', '🚀', 'f3'),
    P('Kiran Gowda', 'Android Developer', 'Indie', 'Just Parathas', 'Shipping a Kannada news app', '📱', 'm2'),
    P('Divya Menon', 'Data Scientist', 'Health-tech', 'Kelvin Scale', 'Happy to talk ML careers', '📊', 'f2'),
    P('Arvind Reddy', 'Engineering Manager', 'SaaS', 'Flavours of Andhra', 'Mentoring first-time leads', '🧭', 'm5'),
    P('Neha Sharma', 'UX Researcher', 'Edtech', 'Belgian Waffles', 'Need 5 people for a 20-min interview', '🔍', 'f4'),
    P('Sandeep Nair', 'DevOps Engineer', 'Between jobs', 'Sendhoor Coffee', 'Open to work, Kubernetes + AWS', '🛠️', 'm3', { open_to_work: true }),
    P('Farah Khan', 'Brand Designer', 'Freelance', 'Thyme - Wood Fired Pizzeria', 'Open to logo and packaging gigs', '✏️', 'f5'),
    P('Manoj Patil', 'Community Builder', 'Builders of East Blr', 'Patil Katta', 'Running a builders\' walk Saturday', '🤝', 'm4')
  ],
  marathahalli: [
    P('Pooja Iyer', 'Frontend Engineer', 'E-commerce', 'Long Boat Brewing Co.', 'Learning Three.js, say hi', '🌱', 'f2'),
    P('Vikram Shetty', 'Angel Investor', 'Ex-founder', 'Frenzy Taproom', 'Office hours on Fridays', '💼', 'm5'),
    P('Lakshmi V', 'Product Manager', 'Mobility', 'The Ramanatheswaram Cafe', 'Looking for early users', '🧪', 'f1'),
    P('Abdul Rahman', 'QA Engineer', 'Between jobs', 'Madurai Cafe', 'Open to work, automation testing', '🔧', 'm2', { open_to_work: true }),
    P('Tanvi Joshi', 'Growth Marketer', 'D2C brand', 'Huber & Holly', 'Swapping notes on Instagram ads', '📈', 'f4'),
    P('Harsha B', 'iOS Developer', 'Fintech', 'Unitea Hub Cafe', 'Pairing on SwiftUI this week', '🍎', 'm3'),
    P('Meghana Rao', 'Motion Designer', 'Studio', 'Kumar Karam Dosa', 'Open to work', '🎬', 'f3', { open_to_work: true }),
    P('Suresh Kumar', 'Solutions Architect', 'Cloud', "Shakespeare's Pub", 'Ask me about system design interviews', '🏗️', 'm1')
  ],
  brookefield: [
    P('Ananya Rao', 'Founder', 'Climate startup', 'Blue Tokai Coffee Roasters', 'Looking for a technical co-founder', '🚀', 'f1'),
    P('Rahul Bose', 'Full-stack Developer', 'Between jobs', 'Chai Point', 'Open to work, React + Node', '🛠️', 'm2', { open_to_work: true }),
    P('Shreya Das', 'Illustrator', 'Freelance', 'Brookfield Mall', 'Open to album-art gigs', '🖌️', 'f4'),
    P('Aditya Menon', 'ML Engineer', 'Voice AI', 'The Mark Boulevard', 'Building Kannada speech models', '🗣️', 'm1'),
    P('Priya Nair', 'Recruiter', 'Product startups', "McDonald's", 'Hiring designers and PMs', '📣', 'f5'),
    P('Nikhil Jain', 'Security Engineer', 'Bank', 'New Chai Gully', 'Happy to review your threat model', '🔐', 'm4'),
    P('Ishita Ghosh', 'Content Designer', 'Fintech', 'Boho Rooftop restaurant and bar', 'Words, onboarding, microcopy', '✍️', 'f2')
  ],
  whitefield: [
    P('Karthik S', 'Staff Engineer', 'SaaS', 'The Brewseum', 'Hiring senior backend folks', '🧑‍💻', 'm1'),
    P('Riya Menon', 'Product Designer', 'Health-tech', 'Cafe Coffee Day', 'Up for a design crit over coffee', '🎨', 'f1'),
    P('Joseph Thomas', 'Founder', 'B2B payments', 'Corner House', 'Looking for design partners', '🚀', 'm5'),
    P('Sana Sheikh', 'UX Researcher', 'Edtech', 'Chai Venue', 'Need 5 people for a 20-min interview', '🔍', 'f3'),
    P('Deepak Rao', 'Data Engineer', 'Between jobs', 'Adyar Ananda Bhavan', 'Open to work, Spark + dbt', '📊', 'm3', { open_to_work: true }),
    P('Nisha Paul', 'Engineering Manager', 'Mobility', "Leon's", 'Mentoring women in tech', '🧭', 'f5'),
    P('Omar Siddiqui', 'Photographer', 'Freelance', 'Dosa Time', 'Free headshots this Sunday', '📷', 'm2')
  ],
  indiranagar: [
    P('Riya Menon', 'Product Designer', 'Fintech', 'Toit', 'Up for a design crit over coffee', '🎨', 'f1'),
    P('Karthik S', 'Backend Engineer', 'Logistics app', 'Chai Point', 'Hiring two Go engineers', '🧑‍💻', 'm1'),
    P('Ananya Rao', 'Founder', 'Pre-seed, climate', 'Beanlore Coffee Roasters', 'Looking for a technical co-founder', '🚀', 'f3'),
    P('Faiz Ahmed', 'Illustrator', 'Freelance', 'Daily Bread', 'Open to album-art gigs', '✏️', 'm2'),
    P('Meera Iyer', 'Data Scientist', 'Health-tech', 'Karachi Bakery', 'Happy to talk ML careers', '📊', 'f2'),
    P('Arjun Kulkarni', 'Engineering Manager', 'SaaS', "McDonald's", 'Mentoring first-time leads', '🧭', 'm5'),
    P('Nisha Paul', 'Motion Designer', 'Studio', 'Nandini', 'Open to work', '🎬', 'f4', { open_to_work: true }),
    P('Dev Patel', 'ML Engineer', 'Voice AI', 'Flying machine', 'Building Kannada speech models', '🗣️', 'm3')
  ]
};
