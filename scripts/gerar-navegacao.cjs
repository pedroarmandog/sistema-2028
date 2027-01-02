/* Compila a única fonte do menu; nenhuma dependência ou alteração das páginas é necessária. */
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'frontend/sidebar-component/sidebar.html'), 'utf8');
const source = '/* Gerado por scripts/gerar-navegacao.cjs. Edite sidebar.html. */\n' +
  '(function(){"use strict";window.PetHubMenuConfig=Object.freeze({version:"20270102-nav72",html:' +
  JSON.stringify(html).replace(/</g, '\\u003c') + '});})();\n';
fs.writeFileSync(path.join(root, 'frontend/sidebar-component/menu-config.js'), source);
