// Everything that is still open sits here. tools/check-publish.mjs fails while a value is null.
export default {
  name: 'Redeck',
  domain: 'https://redeck.yaronjourno.com',
  // null: the site says that the code comes soon, and shows no link and no clone command
  repo: 'https://github.com/yaronjou/redeck',
  upstream: 'https://github.com/GLAUCOMA82/OldPhoneDeck',
  mixer: 'https://github.com/vorssaint/vorssaint-utils',
  appleDrawings: 'https://developer.apple.com/accessories/dimensional-drawings/',
  // Systems a visitor can set up today. A new one is listed on the setup page only when ready is true.
  systems: [{ phone: 'iPhone', computer: 'Mac', ready: true }, { phone: 'iPhone', computer: 'Windows', ready: false, trial: 'platforms' }], // trial: the branch that holds the source
  // Phones whose stand somebody printed and used. Ids from src/data/phones.json.
  printed: [],
};
