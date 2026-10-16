import http from 'node:http';

async function main() {
  const res = await fetch('http://127.0.0.1:9333/json');
  const tabs = await res.json();
  const cadTab = tabs.find(t => t.url.includes('DadCAD.html'));
  if (!cadTab) {
    console.error('DadCAD tab not found in tabs:', tabs.map(t => t.url));
    process.exit(1);
  }
  console.log('Connecting to:', cadTab.url);
  const ws = new WebSocket(cadTab.webSocketDebuggerUrl);
  let id = 1;
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const reqId = id++;
    const handler = (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id === reqId) {
        ws.removeEventListener('message', handler);
        if (msg.error) reject(msg.error);
        else resolve(msg.result);
      }
    };
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ id: reqId, method, params }));
  });

  await new Promise(r => ws.addEventListener('open', r));

  ws.addEventListener('message', (evt) => {
    const msg = JSON.parse(evt.data);
    if (msg.method === 'Runtime.consoleAPICalled') {
      console.log('CONSOLE:', msg.params.type, msg.params.args.map(a => a.value));
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      console.error('EXCEPTION:', JSON.stringify(msg.params.exceptionDetails));
    }
  });

  await send('Runtime.enable');
  await send('Page.enable');

  for (let i = 0; i < 30; i++) {
    const res = await send('Runtime.evaluate', { expression: 'window.DadCAD?.ready === true' });
    if (res?.result?.value) break;
    await new Promise(r => setTimeout(r, 200));
  }

  // Add cylinder
  console.log('Adding cylinder...');
  await send('Runtime.evaluate', { expression: `document.querySelector('[data-shape="cylinder"]').click()` });
  await new Promise(r => setTimeout(r, 800));

  // Toggle ruler
  console.log('Toggling ruler...');
  await send('Runtime.evaluate', { expression: `document.querySelector('#rulerToggle').click()` });
  await new Promise(r => setTimeout(r, 800));

  const result = await send('Runtime.evaluate', {
    expression: `(() => {
      const overlay = document.querySelector('.ruler-overlay');
      const inlines = Array.from(document.querySelectorAll('.ruler-inline')).map(el => {
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        return {
          className: el.className,
          hidden: el.hidden,
          display: style.display,
          visibility: style.visibility,
          opacity: style.opacity,
          left: el.style.left,
          top: el.style.top,
          rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
          value: el.querySelector('input')?.value
        };
      });
      const paths = Array.from(document.querySelectorAll('.ruler-lines path')).map(p => ({
        cls: p.getAttribute('class'),
        d: p.getAttribute('d'),
        stroke: window.getComputedStyle(p).stroke,
        display: window.getComputedStyle(p).display
      }));
      const panel = document.getElementById('rulerPanel');
      const chip = document.querySelector('.ruler-measure-chip');
      const marker = document.querySelector('.ruler-origin');
      const inputs = {};
      for (const kind of ['Origin','Offset','Size','Gap']) {
        for (let i = 0; i < 3; i++) {
          const key = kind + i;
          const inp = document.querySelector('#ruler' + kind + ' input[aria-label*="' + ['X','Y','Z'][i] + '"]');
          inputs[key] = inp ? { value: inp.value, disabled: inp.disabled, display: window.getComputedStyle(inp).display } : null;
        }
      }
      return {
        rulerToggleActive: document.querySelector('#rulerToggle').classList.contains('active'),
        overlay: {
          hidden: overlay?.hidden,
          display: overlay ? window.getComputedStyle(overlay).display : null,
          rect: overlay ? overlay.getBoundingClientRect() : null
        },
        panel: {
          hidden: panel?.hidden,
          display: panel ? window.getComputedStyle(panel).display : null,
          rect: panel ? panel.getBoundingClientRect() : null
        },
        chip: {
          hidden: chip?.hidden,
          text: chip?.textContent
        },
        marker: {
          hidden: marker?.hidden,
          style: marker ? marker.getAttribute('style') : null
        },
        inputs,
        inlines,
        paths: paths.filter(p => p.d && p.d.length > 0)
      };
    })()`,
    returnByValue: true
  });

  console.log('Result:', JSON.stringify(result.result.value, null, 2));
  ws.close();
}

main().catch(console.error);
