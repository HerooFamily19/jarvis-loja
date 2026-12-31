(() => {
  'use strict';

  function formatBRShort(iso) {
    if (!iso || iso.length < 10) return '';
    return iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(2, 4);
  }

  function findDateForFile(file, events, fallbackText) {
    const cleanName = (file.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const match = events.find(ev =>
      (file.name && file.name.includes(ev.id)) ||
      (cleanName && cleanName.includes(ev.product.slice(0, 14).toLowerCase().replace(/[^a-z0-9]/g, '')))
    );
    if (match) return formatBRShort(match.date);
    const rx = String(fallbackText || '').match(/\b\d{2}\/\d{2}(?:\/\d{2,4})?\b/);
    return rx ? rx[0] : '';
  }

  if (navigator.share) {
    const originalShare = navigator.share.bind(navigator);
    navigator.share = async function (data) {
      if (!data || !Array.isArray(data.files) || data.files.length === 0) {
        return originalShare(data);
      }

      let events = [];
      try {
        events = JSON.parse(localStorage.getItem('jarvis_supplements_calendar_v1') || '[]');
      } catch {}

      const items = data.files.map(file => ({
        file,
        date: findDateForFile(file, events, data.text)
      }));

      // Envio de 1 foto: manda 1 foto + 1 texto para a legenda ir abaixo da foto
      if (items.length === 1) {
        return originalShare({
          files: [items[0].file],
          text: items[0].date || data.text || ''
        });
      }

      // Envio de várias fotos: dispara 1 por vez para cada foto levar sua data abaixo
      return new Promise((resolve) => {
        let index = 0;
        const overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed;inset:0;z-index:10060;background:rgba(0,0,0,0.88);display:grid;place-items:center;padding:16px;';
        overlay.innerHTML = `
          <div style="width:min(380px,92vw);background:#050505;border:1px solid #480000;border-radius:12px;padding:18px;color:#fff;text-align:center;">
            <strong id="seq-title" style="font-size:15px;"></strong>
            <div style="margin:12px 0;"><img id="seq-img" style="max-height:190px;border-radius:8px;border:1px solid #480000;"></div>
            <p id="seq-date" style="font-size:18px;font-weight:800;color:#fff;margin:8px 0;"></p>
            <div style="display:flex;gap:8px;justify-content:center;margin-top:14px;">
              <button id="seq-send" type="button" style="flex:1;padding:10px;background:#480000;border:1px solid #fff;color:#fff;border-radius:8px;font-weight:700;cursor:pointer;">📲 Enviar Este</button>
              <button id="seq-close" type="button" style="padding:10px 14px;background:#18181b;border:1px solid #555;color:#fff;border-radius:8px;cursor:pointer;">Fechar</button>
            </div>
          </div>
        `;
        document.body.append(overlay);

        function updateCard() {
          if (index >= items.length) {
            overlay.remove();
            resolve();
            return;
          }
          const current = items[index];
          overlay.querySelector('#seq-title').textContent = `Produto ${index + 1} de ${items.length}`;
          overlay.querySelector('#seq-img').src = URL.createObjectURL(current.file);
          overlay.querySelector('#seq-date').textContent = current.date ? `Data: ${current.date}` : 'Sem data';
        }

        overlay.querySelector('#seq-send').onclick = async () => {
          const current = items[index];
          try {
            await originalShare({ files: [current.file], text: current.date || '' });
          } catch {}
          index++;
          updateCard();
        };

        overlay.querySelector('#seq-close').onclick = () => {
          overlay.remove();
          resolve();
        };

        updateCard();
      });
    };
  }
})();
