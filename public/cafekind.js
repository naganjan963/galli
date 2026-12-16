// What kind of Bengaluru café a place is, from its name and its OpenStreetMap kind, and how that kind
// looks: a darshini with its yellow board and filter coffee, an Iyengar-style bakery with glass cases of
// puffs and buns, a chai spot, or a specialty roaster. Boards carry Kannada above the English, as they must here.

const DARSHINI = /kaapi|kapi|filter|udupi|udipi|mysore|sagar|bhavan|tiffin|idli|madurai|rameshwaram|ramanatheswaram|amudham|govidham|sendhoor|panjurli|darshini|brahmin|chetty|chaithanya|suma coffee|thalassery|upahara|vihar|andhra|tatte/i;
const BAKERY = /bak|iyengar|bread|cake|pantry|oven|cupcake|patisserie|pastisserie|panetteria|honore|condiments/i;
const CHAI = /chai|\btea\b|teaday|unitea|tea room|chaklivan/i;

export function cafeKind(name = '', k = '') {
  if (DARSHINI.test(name)) return 'darshini';
  if (k === 'tea' || CHAI.test(name)) return 'chai';
  if (k === 'bakery' || BAKERY.test(name)) return 'bakery';
  return 'roaster';
}

export const CAFE_LOOK = {
  darshini: {
    board: ['#F6C324', '#B3261E'],        // yellow board, red letters
    kannada: 'ಕಾಫಿ · ತಿಂಡಿ',                // coffee · tiffin
    awning: ['#B3261E', '#F6C324'], toran: true, glassFront: false,
    table: '#C9CED2', stool: '#D32F2F',   // steel tables, red plastic stools
    menuTitle: 'TODAY\'S MENU', menu: [['Idli vada', 45], ['Masala dosa', 70], ['Rava idli', 50], ['Kesari bath', 40], ['Khara bath', 40], ['Filter coffee', 25], ['Badam milk', 35], ['Tea', 20]],
    walls: '#E9F2E4', dado: '#2E7D5B', counter: 'steel'
  },
  bakery: {
    board: ['#FFE07A', '#7A1E12'],
    kannada: 'ಬೇಕರಿ',                       // bakery
    awning: ['#7A1E12', '#FFF3D6'], toran: true, glassFront: true,
    table: '#C9CED2', stool: '#1565C0',
    menuTitle: 'FRESH FROM THE OVEN', menu: [['Veg puff', 25], ['Egg puff', 30], ['Dil pasand', 30], ['Benne biscuit', 60], ['Honey cake', 30], ['Congress bun', 25], ['Plum cake', 80], ['Tea / coffee', 20]],
    walls: '#FFF6E5', dado: '#B5562F', counter: 'cases'
  },
  chai: {
    board: ['#1F6F5C', '#FFFFFF'],
    kannada: 'ಟೀ · ಕಾಫಿ',                   // tea · coffee
    awning: ['#1F6F5C', '#F4EDE1'], toran: false, glassFront: true,
    table: '#8D6E63', stool: '#F9A825',
    menuTitle: 'CHAI & SNACKS', menu: [['Cutting chai', 20], ['Ginger chai', 30], ['Masala chai', 30], ['Lemon tea', 25], ['Bun maska', 40], ['Samosa', 20], ['Onion pakoda', 40], ['Osmania biscuit', 15]],
    walls: '#F4EDE1', dado: '#1F6F5C', counter: 'wood'
  },
  roaster: {
    board: ['#2B2421', '#F3D9B1'],
    kannada: 'ಕೆಫೆ',                        // café
    awning: null, toran: false, glassFront: true,
    table: '#7B5539', stool: '#C2412D',
    menuTitle: null, menu: [['Pour over', 220], ['Cappuccino', 190], ['Cold brew', 210], ['Filter coffee', 120], ['Croissant', 180], ['Banana bread', 160], ['Veg puff', 70], ['Cookies', 90]],
    walls: '#F3EADB', dado: null, counter: 'espresso'
  }
};
export const lookOf = (name, k) => CAFE_LOOK[cafeKind(name, k)];
