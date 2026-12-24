'use strict';

/*
 * 把 index.html + style.css + engine.js + ui.js 内联成单个 HTML 文件。
 * 产物：_out/hacknet.html（可直接双击打开，离线可用）
 * 用法：node build.js
 */

const fs = require('fs');
const path = require('path');

const root = __dirname;
const outDir = path.join(root, '_out');
fs.mkdirSync(outDir, { recursive: true });

let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const engine = fs.readFileSync(path.join(root, 'engine.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'ui.js'), 'utf8');

function safeScript(js) {
  return js.replace(/<\/script/gi, '<\\/script');
}

html = html.replace(
  '<link rel="stylesheet" href="style.css">',
  '<style>\n' + css + '\n</style>'
);

// 用函数形式避免 $& 之类的替换陷阱
html = html.replace(
  '<script src="engine.js"></script>',
  () => '<script>\n' + safeScript(engine) + '\n</script>'
);
html = html.replace(
  '<script src="ui.js"></script>',
  () => '<script>\n' + safeScript(ui) + '\n</script>'
);

if (html.includes('src="engine.js"') || html.includes('href="style.css"')) {
  console.error('内联失败：仍残留外部引用');
  process.exit(1);
}

const outFile = path.join(outDir, 'hacknet.html');
fs.writeFileSync(outFile, html, 'utf8');
console.log(`已生成 ${outFile}（${Buffer.byteLength(html, 'utf8')} 字节）`);
