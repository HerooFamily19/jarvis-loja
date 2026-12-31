(() => {
  'use strict';

  function formatBRShort(iso) {
    if (!iso || iso.length < 10) return '';
    return iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(2, 4);
  }

  async function copyTextGuaranteed(text) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return;
      } catch {}
    }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    } catch {}
  }

  function getCheckedDatesInOrder(events) {
    const checkedBoxes = Array.from(document.querySelectorAll('#loja-catalog-list input[type="checkbox"]:checked'));
    return checkedBoxes.map(cb => {
      const row = cb.closest('li');
      const badge = row?.querySelector('span')?.textContent?.trim() || '';
      if (/^\d{2}\/\d{2}\/\d{2,4}$/.test(badge)) return badge;
      const titleText = row?.querySelector('strong')?.textContent?.trim() || '';
      const ev = events.find(e => titleText && e.product.includes(titleText));
      return ev ? formatBRShort(ev.date) : '';
    });
  }

  function findDateForFile(file, index, events, checkedDates, fallbackText) {
    const cleanName = (file.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const match = events.find(ev =>
      (file.name && file.name.includes(ev.id)) ||
      (cleanName && cleanName.includes(ev.product.slice(0, 14).toLowerCase().replace(/[^a-z0-9]/g, '')))
    );
    if (match) return formatBRShort(match.date);
    if (checkedDates[index]) return checkedDates[index];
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

      const checkedDates = getCheckedDatesInOrder(events);
      const items = data.files.map((file, idx) => ({
        file,
        date: findDateForFile(file, idx, events, checkedDates, data.text)
      }));

      // 1 foto: copia a data garantidamente para Ctrl+V e abre o compartilhar da foto
      if (items.length === 1) {
        const caption = items[0].date || data.text || '';
        await copyTextGuaranteed(caption);
        return originalShare({ files: [items[0].file] });
      }

      // Várias fotos: fila sequencial copiando cada data garantidamente para Ctrl+V
      return new Promise((resolve) => {
        let index = 0;
        const overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed;inset:0;z-index:10060;background:rgba(0,0,0,0.88);display:grid;place-items:center;padding:16px;';
        overlay.innerHTML = `
          <div style="width:min(380px,92vw);background:#050505;border:1px solid #480000;border-radius:12px;padding:18px;color:#fff;text-align:center;">
            <strong id="seq-title" style="font-size:15px;"></strong>
            <div style="margin:12px 0;"><img id="seq-img" style="max-height:190px;border-radius:8px;border:1px solid #480000;"></div>
            <p id="seq-date" style="font-size:18px;font-weight:800;color:#fff;margin:6px 0;"></p>
            <small style="color:#aaa;display:block;margin-bottom:10px;">Ao abrir o WhatsApp, aperte Ctrl+V na legenda</small>
            <div style="display:flex;gap:8px;justify-content:center;">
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
          await copyTextGuaranteed(current.date || '');
          try {
            await originalShare({ files: [current.file] });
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
