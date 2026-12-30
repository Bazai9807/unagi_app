const fs = require('node:fs');
const path = require('node:path');
const sharp = require('../backend/node_modules/sharp');

const root = path.join(__dirname, '..');
const output = path.join(root, 'artifacts', 'google-play', 'previews');
fs.mkdirSync(output, {recursive: true});

const items = [
  {file:'01-video.png', source:'home.png', eyebrow:'01 / ГЛАВНАЯ', title:['ВКУС','НАЧИНАЕТСЯ','ЗДЕСЬ'], sub:'Открой UNAGI и найди своё.', light:true},
  {file:'02-menu.png', source:'menu.png', eyebrow:'02 / МЕНЮ', title:['ЛЮБИМОЕ','ПОД РУКОЙ'], sub:'Роллы, сеты и комбо — выбирай.', light:false},
  {file:'03-product.png', source:'set-product.png', eyebrow:'03 / КАРТОЧКА БЛЮДА', title:['АППЕТИТНО','С ПЕРВОГО','ВЗГЛЯДА'], sub:'Рассмотри блюдо перед заказом.', light:true},
  {file:'04-cart.png', source:'cart.png', eyebrow:'04 / КОРЗИНА', title:['ТВОЙ ВЫБОР.','ТВОЙ МОМЕНТ.'], sub:'Доставка или самовывоз — решать тебе.', light:false},
];

const escape = s => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));

async function render(item){
  const W=1080,H=1920, ink=item.light?'#17191F':'#F9F7F2';
  const bg=item.light?'#FBF7F1':'#17191F';
  const muted=item.light?'#56514F':'#C7C4BF';
  const titleY=item.title.length===3?176:199;
  const text=item.title.map((line,i)=>`<text x="80" y="${titleY+i*78}" font-family="Arial,sans-serif" font-size="72" font-weight="800" letter-spacing="-2" fill="${ink}">${escape(line)}</text>`).join('');
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="${bg}"/><stop offset="1" stop-color="${item.light?'#F5EBE1':'#24222A'}"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#bg)"/>
    <circle cx="960" cy="955" r="530" fill="${item.light?'#FFE2C4':'#54301F'}" opacity=".55"/>
    <circle cx="960" cy="955" r="405" fill="none" stroke="#EE690B" stroke-width="56" opacity=".86"/>
    <path d="M0 1110 C125 1050 205 1130 250 1230" fill="none" stroke="#EE690B" stroke-width="45" opacity=".24"/>
    <rect x="80" y="61" width="132" height="38" rx="19" fill="#E95C03"/>
    <text x="146" y="87" text-anchor="middle" font-family="Arial,sans-serif" font-size="21" font-weight="700" fill="#FFF">UNAGI</text>
    <text x="998" y="88" text-anchor="end" font-family="Arial,sans-serif" font-size="22" font-weight="700" letter-spacing="2" fill="${muted}">${escape(item.eyebrow)}</text>
    ${text}
    <text x="82" y="${item.title.length===3?431:374}" font-family="Arial,sans-serif" font-size="31" fill="${muted}">${escape(item.sub)}</text>
    <rect x="134" y="471" width="812" height="1454" rx="84" fill="#000" opacity=".18"/>
    <rect x="146" y="457" width="788" height="1454" rx="84" fill="#08090B" stroke="${item.light?'#24242A':'#6D4A36'}" stroke-width="6"/>
    <rect x="174" y="483" width="732" height="1404" rx="55" fill="#17191F"/>
    <rect x="453" y="1870" width="174" height="8" rx="4" fill="#72747A" opacity=".65"/>
  </svg>`;
  const source=path.join(root,'artifacts','screenshots',item.source);
  const top=item.source==='set-product.png'?305:100;
  const cropped=await sharp(source).extract({left:0,top,width:1080,height:2300-top})
    .resize(732,1404,{fit:item.source==='set-product.png'?'contain':'cover',position:'top',background:'#17191F'}).png().toBuffer();
  const mask=Buffer.from('<svg width="732" height="1404"><rect width="732" height="1404" rx="55" fill="white"/></svg>');
  const screen=await sharp(cropped).composite([{input:mask,blend:'dest-in'}]).png().toBuffer();
  await sharp(Buffer.from(svg)).composite([{input:screen,left:174,top:483}]).png({compressionLevel:9}).toFile(path.join(output,item.file));
}

Promise.all(items.map(render)).then(()=>console.log('Готово:',output)).catch(error=>{console.error(error);process.exitCode=1;});
