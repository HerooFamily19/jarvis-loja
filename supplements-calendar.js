(() => {
  'use strict';

  const NOTEPAD_KEY = 'jarvis_loja_notepad_v1';
  const CALENDAR_KEY = 'jarvis_supplements_calendar_v1';
  const FILES_KEY = 'jarvis_loja_files_v1';
  const EXCLUDED_KEY = 'jarvis_loja_notepad_exclusions_v1';
  const SHARE_TEMPLATE_KEY = 'jarvis_loja_share_template_v1';
  const FILE_HEADING = /^--- Arquivo assimilado: (.+) ---$/u;
  const NOTEPAD_SOURCE = 'notepad';
  const legacyMonthPrefix = /^\d{2}\/\d{4}\s*-\s*/;
  const fileSource = name => 'file:' + nameKey(name);
  const LEGACY_MONTHLY = /Validade mensal \(MM\/AA\)(?:\s*—\s*girar\/vender até o último dia do mês)?/gi;
  const hasLegacyMonthly = text => /Validade mensal \(MM\/AA\)/i.test(text);
  const cleanNote = text => (text || '').replace(LEGACY_MONTHLY, '').split(' · ').map(part => part.trim()).filter(Boolean).join(' · ');
  const months = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto',
    'setembro', 'outubro', 'novembro', 'dezembro'];
  const portugueseMonth = months.join('|').replace('ç', '[çc]');
  const monthNumber = word => months.indexOf(word.toLowerCase().replace(/^marco$/, 'março')) + 1;
  const completeDate = /(?<![\p{L}\d/])(?:dia\s+)?(?<day>\d{1,2})\/(?<numericMonth>\d{1,2})\/(?<year>\d{4}|\d{2})(?![\p{L}\d/])/iu;
  const dayAndMonth = new RegExp(
    String.raw`(?<![\p{L}\d/])(?:dia\s+)?(?<day>\d{1,2})(?:\/(?<numericMonth>0?[1-9]|1[0-2])|-(?<dashedMonth>0?[1-9]|1[0-2])|\s+de\s+(?<wordMonth>${portugueseMonth})(?:\s+de\s+(?<wordYear>\d{4}))?)(?![\p{L}\d/]|-\d)`, 'iu');
  const monthlyDate = /(?<![\p{L}\d/])(?<expiryMonth>0?[1-9]|1[0-2])\/(?<expiryYear>20(?:2[4-9]|[3-9]\d)|2[4-9]|[3-9]\d)(?![\p{L}\d/])/u;
  const findDate = line => completeDate.exec(line) || dayAndMonth.exec(line) || monthlyDate.exec(line);
  const cleanLine = line => line.replace(/&#x20;|&nbsp;/gi, ' ')
    .replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/gu, '').trim();
  const monthHeading = new RegExp(
    String.raw`^(?:m[eê]s\s+(?<number>0?[1-9]|1[0-2])|(?:m[eê]s\s+)?(?<word>${portugueseMonth}))(?:(?:\s+de\s+|\s*[/–—-]\s*|\s+)(?<year>\d{4}))?$`, 'iu');
  const rulePattern = /^(?:todos\s+(?:os\s+(?:produtos|itens)\s+)?d[eo]\s+dia\b|(?:observa[çc][ãa]o|observa[çc][õo]es|regras?|obs\.?)(?:\s|:|$))/iu;
  const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long' });
  const monthTitle = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
  const joinList = new Intl.ListFormat('pt-BR');
  const byId = id => document.getElementById(id);
  const pad = number => String(number).padStart(2, '0');
  const dateKey = date => [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
  const shortDate = date => date.slice(8, 10) + '/' + date.slice(5, 7);
  const nameKey = text => text.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
  const searchKey = text => nameKey(text).normalize('NFD').replace(/\p{M}/gu, '');
  const validPhoto = value => typeof value === 'string' &&
    /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value);
  const eventKey = ({ product, date }) => date + '::' + nameKey(product);
  const cleanEdge = text => text.replace(/^[\s•:;–—-]+|[\s•:;–—-]+$/gu, '');
  const normalizeDate = (year, month, day) => {
    if (![year, month, day].every(Number.isInteger) || year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 ||
        day > new Date(year, month, 0).getDate()) return null;
    return year + '-' + pad(month) + '-' + pad(day);
  };

  function cleanProduct(product) {
    return cleanEdge(product.replace(legacyMonthPrefix, '').replace(completeDate, '').replace(/\(\s*\)|\[\s*\]/g, '').trim()) || product;
  }

  function legacyImport(event) {
    return event.source === 'notepad' && !event.editedFrom && (
      [event.product, event.note, event.promoNote].some(hasLegacyMonthly) ||
      (event.date.endsWith('-31') && (completeDate.test(event.product) || completeDate.test(event.note || '')))
    );
  }

  function repairImportedEvent(event, incoming) {
    if (!legacyImport(event)) return event;
    const product = cleanProduct(cleanNote(event.product));
    const note = cleanNote(event.note);
    const explicit = completeDate.exec(event.product) || (event.date.endsWith('-31') && completeDate.exec(note));
    const fromText = explicit && resolveDate(explicit, new Date());
    const exact = fromText && incoming.get(eventKey({ product, date: fromText }));
    const original = incoming.get(eventKey({ product, date: event.date }));
    // A single exact-date entry in the same month can replace a legacy month-end entry.
    const sameMonth = [...incoming.values()].filter(entry => !entry.monthlyValidity &&
      entry.date.startsWith(event.date.slice(0, 7)) && nameKey(entry.product) === nameKey(product));
    const replacement = exact || original || (sameMonth.length === 1 ? sameMonth[0] : null);
    const date = replacement?.date || fromText || event.date;
    const noteWithoutRepeatedDate = explicit && note === explicit[0] ? '' : note;
    return {
      ...event,
      product: replacement?.product || product,
      date,
      note: replacement?.note || noteWithoutRepeatedDate,
      promoNote: replacement?.promoNote || cleanNote(event.promoNote),
      monthlyValidity: replacement?.monthlyValidity ?? (date === event.date &&
        (event.monthlyValidity || [event.product, event.note, event.promoNote].some(hasLegacyMonthly)))
    };
  }

  function loadList(key) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  }

  function trailingNote(text) {
    if (!text.endsWith(')')) return null;
    let depth = 0;
    for (let i = text.length - 1; i >= 0; i--) {
      if (text[i] === ')') depth++;
      else if (text[i] === '(' && --depth === 0) {
        const product = text.slice(0, i).trim(), note = text.slice(i + 1, -1).trim();
        return product && note ? { product, note } : null;
      }
    }
    return null;
  }

  function yearFor(month, now) {
    return now.getFullYear() + Number(month < now.getMonth() + 1);
  }

  function resolveDate(match, now, context) {
    const { expiryMonth, expiryYear, day, numericMonth, year, dashedMonth, wordMonth, wordYear } = match.groups;
    if (expiryMonth) {
      const month = Number(expiryMonth);
      const fullYear = Number(expiryYear) + (expiryYear.length === 2 ? 2000 : 0);
      const lastDay = new Date(fullYear, month, 0).getDate();
      return normalizeDate(fullYear, month, lastDay);
    }
    const month = wordMonth ? monthNumber(wordMonth) : Number(numericMonth || dashedMonth);
    const fallbackYear = context?.month === month ? context.year : yearFor(month, now);
    const fullYear = year?.length === 2 ? 2000 + Number(year) : Number(year || wordYear) || fallbackYear;
    return normalizeDate(fullYear, month, Number(day));
  }

  function readNotepad(raw, now = new Date()) {
    const entries = new Map(), rules = new Map();
    let activeDate = null, context = null, monthlyValidity = false, skipped = 0;
    for (const rawLine of String(raw ?? '').split(/\r\n?|\n/)) {
      const line = cleanLine(rawLine.replace(LEGACY_MONTHLY, '')).replace(/^#{1,6}\s+|^(?:[-*+]\s+|\d+[.)]\s+)/u, '').trim();
      if (!/[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(line)) continue;
      if (/^--- Arquivo assimilado: .* ---$/.test(line)) {
        activeDate = context = null;
        continue;
      }

      const heading = monthHeading.exec(cleanEdge(line));
      if (heading) {
        const { number, word, year } = heading.groups;
        const month = number ? Number(number) : monthNumber(word);
        context = { month, year: Number(year) || yearFor(month, now) };
        activeDate = null;
        continue;
      }

      if (rulePattern.test(line)) {
        const written = findDate(line);
        const namedDay = /\bdia\s+(\d{1,2})(?!\d)/iu.exec(line)?.[1];
        const date = written ? resolveDate(written, now, context)
          : namedDay ? context && normalizeDate(context.year, context.month, Number(namedDay)) : activeDate;
        const note = /^regra\b/iu.test(line) ? line.replace(/^regra[^:]*:\s*/iu, '').trim() : line;
        if (date && note) rules.set(date, note);
        else if (cleanEdge(line).length > 0 && !/^(?:observa[çc][ãa]o|observa[çc][õo]es|obs\.?|regras?)$/iu.test(cleanEdge(line))) skipped++;
        activeDate = null;
        continue;
      }

      let match = findDate(line);
      let stalePrefix = null;
      if (match?.index === 0 && match.groups.year && match.groups.day === '31') {
        const suffix = line.slice(match[0].length);
        const exact = completeDate.exec(suffix);
        const staleDate = resolveDate(match, now, context);
        const exactDate = exact && resolveDate(exact, now, context);
        if (staleDate && exactDate && exactDate !== staleDate && exactDate.slice(0, 7) === staleDate.slice(0, 7) &&
            /^[\s)\]]*$/.test(suffix.slice(exact.index + exact[0].length))) {
          stalePrefix = match;
          exact.index += match[0].length;
          match = exact;
        }
      }
      const dayHeading = !match && /^(?:dia\s+)?(\d{1,2})(?:\s*[:–—-]\s*(.*))?\s*$/iu.exec(line);
      let product = line, note = '';
      if (match || dayHeading) {
        monthlyValidity = Boolean(match?.groups.expiryMonth);
        activeDate = match ? resolveDate(match, now, context)
          : context && normalizeDate(context.year, context.month, Number(dayHeading[1]));
        if (!activeDate) { skipped++; continue; }
        context = { year: Number(activeDate.slice(0, 4)), month: Number(activeDate.slice(5, 7)) };
        if (match) {
          let before = cleanEdge(line.slice(stalePrefix?.[0].length || 0, match.index));
          const leadingMonth = monthlyDate.exec(before);
          if (match.groups.year && leadingMonth?.index === 0) before = cleanEdge(before.slice(leadingMonth[0].length));
          if (monthlyValidity && /^(?:validade|vencimento|m[eê]s(?:\/ano)?)$/iu.test(before)) before = '';
          let after = cleanEdge(line.slice(match.index + match[0].length));
          if (before.endsWith('(') && after.startsWith(')')) {
            before = cleanEdge(before.slice(0, -1));
            after = cleanEdge(after.slice(1));
          }
          product = before || after;
          note = before ? after : '';
        } else {
          product = dayHeading[2] || '';
        }
        if (!product) continue;
      }
      if (!activeDate || !/\p{L}/u.test(product)) { skipped++; continue; }
      const detail = trailingNote(product);
      if (detail) {
        product = detail.product;
        note = [detail.note, note].filter(Boolean).join(' · ');
      }
      product = product.replace(legacyMonthPrefix, '').trim();
      if (!product) continue;
      const entry = { product, date: activeDate, note, monthlyValidity, status: 'scheduled', source: 'notepad' };
      const key = eventKey(entry), duplicate = entries.get(key);
      if (!duplicate) entries.set(key, entry);
      else {
        duplicate.monthlyValidity ||= monthlyValidity;
        if (!duplicate.note && note) duplicate.note = note;
      }
    }
    return { entries, rules, skipped };
  }

  function openPhotoDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('jarvis_loja_photos_db', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('photos', { keyPath: 'eventId' });
      let blocked = false;
      request.onsuccess = () => {
        if (blocked) request.result.close();
        else resolve(request.result);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(new Error('Feche as outras janelas da Loja e tente novamente.'));
      };
    });
  }

  async function photoTransaction(mode, run) {
    const db = await openPhotoDB();
    try {
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction('photos', mode);
        transaction.onabort = () => reject(transaction.error || new Error('Operação de fotos cancelada.'));
        transaction.oncomplete = () => resolve(request?.result);
        let request;
        try {
          request = run(transaction.objectStore('photos'));
        } catch (error) {
          transaction.abort();
          reject(error);
        }
      });
    } finally {
      db.close();
    }
  }

  const JarvisLojaPhotoDB = {
    savePhoto(eventId, dataUrl) {
      return photoTransaction('readwrite', store => store.put({ eventId, dataUrl }));
    },
    async getPhoto(eventId) {
      const record = await photoTransaction('readonly', store => store.get(eventId));
      return record?.dataUrl;
    },
    deletePhoto(eventId) {
      return photoTransaction('readwrite', store => store.delete(eventId));
    },
    async getAllPhotos() {
      const records = await photoTransaction('readonly', store => store.getAll());
      return new Map(records.map(({ eventId, dataUrl }) => [eventId, dataUrl]));
    },
    applyChanges(changes) {
      if (changes.size === 1) {
        const [[id, dataUrl]] = changes;
        return dataUrl ? this.savePhoto(id, dataUrl) : this.deletePhoto(id);
      }
      return photoTransaction('readwrite', store => {
        for (const [eventId, dataUrl] of changes) {
          if (dataUrl) store.put({ eventId, dataUrl });
          else store.delete(eventId);
        }
      });
    }
  };

  let photos = new Map();
  let calendarQueue = Promise.resolve();

  function queueCalendar(task) {
    const operation = calendarQueue.then(task);
    calendarQueue = operation.catch(() => {});
    return operation;
  }

  function loadCalendar() {
    return loadList(CALENDAR_KEY).map(item => {
      if (!item || typeof item !== 'object') return item;
      const photo = photos.get(item.id);
      return photo ? { ...item, imageData: photo } : item;
    });
  }

  function calendarMetadata(items) {
    return JSON.stringify(items.map(({ imageData, hasImage, ...item }) =>
      validPhoto(imageData) || hasImage ? { ...item, hasImage: true } : item));
  }

  // Grava o IndexedDB primeiro. Se o localStorage rejeitar a mudança,
  // restaura somente as fotos tocadas pela operação.
  async function commitCalendar(items, writeMetadata, replace = false) {
    const changes = new Map();
    const desired = new Map(items.filter(item => validPhoto(item.imageData))
      .map(item => [item.id, item.imageData]));
    const currentIds = new Set(items.map(item => item.id));
    const removed = new Set(loadList(CALENDAR_KEY).map(item => item?.id));
    for (const [id, data] of desired) {
      if (photos.get(id) !== data) changes.set(id, data);
    }
    for (const id of photos.keys()) {
      if (replace ? !desired.has(id) : removed.has(id) && !currentIds.has(id)) {
        changes.set(id, undefined);
      }
    }
    const metadata = calendarMetadata(items);
    if (changes.size) await JarvisLojaPhotoDB.applyChanges(changes);
    try {
      if (writeMetadata) writeMetadata(metadata);
      else localStorage.setItem(CALENDAR_KEY, metadata);
    } catch (error) {
      if (changes.size) {
        const previous = new Map([...changes.keys()].map(id => [id, photos.get(id)]));
        await JarvisLojaPhotoDB.applyChanges(previous);
      }
      throw error;
    }
    for (const [id, data] of changes) {
      if (data) photos.set(id, data);
      else photos.delete(id);
    }
  }

  function pruneLegacyEvents(stored) {
    const valid = stored.filter(event => typeof event?.product === 'string' &&
      !/&#x20;/i.test(event.product) && cleanLine(event.product));
    const cleanEvents = new Map(valid.filter(event => !legacyMonthPrefix.test(event.product))
      .map(event => [eventKey(event), event]));
    const remaining = valid.filter(event => {
      if (!legacyMonthPrefix.test(event.product)) return true;
      const product = event.product.replace(legacyMonthPrefix, '').trim();
      const clean = cleanEvents.get(eventKey({ product, date: event.date }));
      if (!clean) return true;
      if (event.status === 'promotion') clean.status = 'promotion';
      clean.monthlyValidity ??= event.monthlyValidity;
      for (const field of ['note', 'promoNote', 'imageData']) {
        if (!clean[field] && event[field]) clean[field] = event[field];
      }
      if (Array.isArray(clean.sourceFiles) || Array.isArray(event.sourceFiles)) {
        clean.sourceFiles = [...new Set([...(clean.sourceFiles || []), ...(event.sourceFiles || [])])];
      }
      return false;
    });
    return remaining;
  }

  function initialMonth(items, now = new Date()) {
    const year = now.getFullYear();
    if (items.some(event => event.date.startsWith(year + '-'))) return now;
    const firstFuture = items.reduce((first, event) =>
      Number(event.date.slice(0, 4)) > year && (!first || event.date < first) ? event.date : first, '');
    if (!firstFuture) return now;
    const [nextYear, nextMonth] = firstFuture.split('-').map(Number);
    return new Date(nextYear, nextMonth - 1, 1);
  }

  function notepadSections(raw) {
    const sections = [{ heading: '', lines: [] }];
    for (const line of String(raw ?? '').split(/\r\n?|\n/)) {
      const heading = FILE_HEADING.exec(line.trim());
      if (heading) sections.push({ heading: line, name: heading[1], lines: [] });
      else sections.at(-1).lines.push(line);
    }
    return sections;
  }

  function readSources(raw, sourceFile) {
    const sources = new Map();
    const sections = sourceFile ? [{ name: sourceFile, lines: [raw] }] : notepadSections(raw);
    let skipped = 0;
    for (const { name, lines } of sections) {
      const source = name ? fileSource(name) : NOTEPAD_SOURCE;
      const parsed = readNotepad(lines.join('\n'));
      if (!sources.has(source)) sources.set(source, new Map());
      const entries = sources.get(source);
      for (const [key, entry] of parsed.entries) {
        entries.set(key, {
          ...entry,
          promoNote: cleanNote(parsed.rules.get(entry.date))
        });
      }
      skipped += parsed.skipped;
    }
    return { sources, skipped };
  }

  let events = pruneLegacyEvents(loadCalendar());
  let month = initialMonth(events);
  let selectedDate = null;
  let radarSpeech = '';
  const noteField = byId('jarvis-loja-notepad');
  const form = byId('loja-event-form');
  const feedback = byId('loja-calendar-feedback');
  const list = byId('loja-event-list');
  const workspace = byId('supplements-calendar-workspace');
  const calendar = byId('loja-annual-grid');
  const circuitCanvas = byId('loja-circuit-canvas');
  const circuitContext = circuitCanvas.getContext('2d');
  const reactor = calendar.querySelector('.loja-reactor-wrap');
  const core = calendar.querySelector('.loja-core');
  const monthBlocks = [byId('loja-months-first'), byId('loja-months-second')];
  const attachmentInput = byId('jarvis-loja-file-input');
  const attachmentButton = byId('btn-jarvis-loja-upload');
  const attachmentStatus = byId('loja-files-status');
  const attachmentList = byId('jarvis-loja-files');
  async function saveEvents(items) {
    await commitCalendar(items);
    events = items;
    render();
  }

  function migrateSources(raw, items) {
    const { sources } = readSources(raw);
    for (const event of items) {
      if (event.source !== 'notepad' || Array.isArray(event.sourceFiles)) continue;
      const key = eventKey(event);
      event.sourceFiles = [...sources].filter(([, entries]) => entries.has(key)).map(([source]) => source);
      if (!event.sourceFiles.length) {
        event.sourceFiles.push(event.sourceFile ? fileSource(event.sourceFile) : NOTEPAD_SOURCE);
      }
    }
  }

  window.jarvisParseLojaNotepad = (raw, options) => queueCalendar(() => parseLojaNotepad(raw, options));

  async function parseLojaNotepad(raw, { appendMode = false, sourceFile, repairLegacy = false } = {}) {
    const { sources, skipped } = readSources(raw, sourceFile);
    const stored = pruneLegacyEvents(loadCalendar());
    migrateSources(localStorage.getItem(NOTEPAD_KEY) || '', stored);
    // Uma reimportação da linha original continua apontando para o produto corrigido.
    const editedImports = new Map(stored.filter(event => event.editedFrom)
      .map(event => [event.editedFrom, event]));
    const incoming = new Map();
    for (const [source, entries] of sources) {
      for (const [key, entry] of entries) {
        const edited = editedImports.get(key);
        const incomingKey = edited ? eventKey(edited) : key;
        if (!incoming.has(incomingKey)) {
          incoming.set(incomingKey, {
            ...entry, product: edited?.product ?? entry.product, date: edited?.date ?? entry.date, sourceFiles: []
          });
        }
        const sourceFiles = incoming.get(incomingKey).sourceFiles;
        if (!sourceFiles.includes(source)) sourceFiles.push(source);
      }
    }
    const excluded = loadList(EXCLUDED_KEY).map(key => key.replace(/^(\d{4}-\d{2}-\d{2})\|/, '$1::'));
    const suppressed = new Set(sourceFile || appendMode || repairLegacy ? excluded : excluded.filter(key => incoming.has(key)));

    const existing = new Map();
    for (const event of stored) {
      const repaired = repairLegacy ? repairImportedEvent(event, incoming) : event;
      const key = eventKey(repaired), duplicate = existing.get(key);
      if (!duplicate) existing.set(key, repaired);
      else if (repairLegacy) {
        const preferred = repaired.source === 'manual' ? repaired : duplicate;
        existing.set(key, {
          ...preferred,
          imageData: preferred.imageData || duplicate.imageData || repaired.imageData,
          status: duplicate.status === 'promotion' || repaired.status === 'promotion' ? 'promotion' : preferred.status,
          sourceFiles: [...new Set([...(duplicate.sourceFiles || []), ...(repaired.sourceFiles || [])])]
        });
      } else existing.set(key, { ...repaired, imageData: repaired.imageData || duplicate.imageData });
    }
    const targetSource = sourceFile ? fileSource(sourceFile) : null;
    const keepsSource = source => targetSource ? source !== targetSource : appendMode;
    let addedCount = 0, keptCount = 0, updated = 0, removedCount = 0, focusDate;
    const next = new Map();
    const removedPhotos = new Map();
    for (const [key, event] of existing) {
      const retained = (event.sourceFiles || []).filter(keepsSource);
      if (event.source !== 'notepad' || retained.length || (repairLegacy && !incoming.has(key))) {
        next.set(key, { ...event, sourceFiles: retained.length ? retained : event.sourceFiles });
      }
      else if (!incoming.has(key) || suppressed.has(key)) {
        removedCount++;
        if (!incoming.has(key)) {
          const name = nameKey(event.product);
          const candidates = removedPhotos.get(name) || [];
          candidates.push(event);
          removedPhotos.set(name, candidates);
        }
      }
    }
    const newCounts = new Map();
    for (const [key, entry] of incoming) {
      if (!existing.has(key) && !suppressed.has(key)) {
        const name = nameKey(entry.product);
        newCounts.set(name, (newCounts.get(name) || 0) + 1);
      }
    }
    for (const [key, entry] of incoming) {
      if (suppressed.has(key)) continue;
      focusDate ??= entry.date;
      const previous = existing.get(key);
      const sourceFiles = [...new Set([...(next.get(key)?.sourceFiles || []), ...entry.sourceFiles])];
      if (previous) {
        keptCount++;
        const event = previous.source === 'notepad' && !previous.editedFrom
          ? { ...previous, note: entry.note || (repairLegacy ? previous.note : ''),
              promoNote: entry.promoNote || (repairLegacy ? previous.promoNote : ''), monthlyValidity: entry.monthlyValidity, sourceFiles }
          : { ...previous, sourceFiles };
        if (event.note !== previous.note || event.promoNote !== previous.promoNote) updated++;
        next.set(key, event);
      } else {
        const name = nameKey(entry.product);
        const candidates = removedPhotos.get(name);
        const replaced = newCounts.get(name) === 1 && candidates?.length === 1 ? candidates[0] : null;
        const imageData = replaced?.sourceFiles?.some(source => entry.sourceFiles.includes(source))
          ? replaced.imageData : undefined;
        next.set(key, { id: crypto.randomUUID(), ...entry, imageData });
        addedCount++;
      }
    }
    if (repairLegacy) {
      month = initialMonth([...next.values()]);
    } else if (focusDate) {
      const [year, m] = focusDate.split('-').map(Number);
      month = new Date(year, m - 1, 1);
      selectedDate = null;
    }
    await saveEvents([...next.values()]);
    if (suppressed.size !== excluded.length) localStorage.setItem(EXCLUDED_KEY, JSON.stringify([...suppressed]));
    const message = '✅ Sincronizado: ' + addedCount + ' novo(s) produto(s) adicionado(s) (' +
      keptCount + ' já existentes mantidos).' + (removedCount ? ' ' + removedCount + ' removido(s).' : '');
    byId('loja-notepad-status').textContent = message;
    return { addedCount, keptCount, imported: addedCount, matched: addedCount + keptCount, removedCount, updated, skipped,
      excluded: [...incoming.keys()].filter(key => suppressed.has(key)).length, message };
  }

  async function syncNotepad() {
    try {
      await window.jarvisParseLojaNotepad(noteField.value);
    } catch (error) {
      byId('loja-notepad-status').textContent = 'Falha ao sincronizar: ' + error.message;
    }
  }

  const sorted = (a, b) => a.date.localeCompare(b.date) || a.product.localeCompare(b.product, 'pt-BR');

  function radar(now) {
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const prefix = dateKey(nextMonth).slice(0, 7);
    const upcoming = events.filter(event => event.date.startsWith(prefix)).sort(sorted);
    const label = monthTitle.format(nextMonth);
    const dates = new Set(upcoming.map(event => event.date));
    byId('loja-open-radar').textContent = '🔔 Radar (' + upcoming.length + ')';
    byId('loja-radar-title').textContent = 'Radar antecipado · ' + label;
    byId('loja-center-status').textContent = '● RADAR ATIVO · MÊS ALVO: ' + monthName.format(nextMonth).toLocaleUpperCase('pt-BR');
    byId('loja-radar-message').textContent = upcoming.length
      ? upcoming.length + ' produto(s) agendado(s) em ' + dates.size + ' data(s).'
      : 'Nenhum produto agendado para ' + label + '.';
    byId('loja-radar-list').replaceChildren(...upcoming.map(event => renderEvent(event)));
    radarSpeech = upcoming.length ? 'Aviso antecipado para ' + label + '. ' +
      joinList.format(upcoming.map(event => cleanProduct(event.product) + ', ' + shortDate(event.date))) +
      '. Organize as promoções na loja!' : '';
    byId('loja-radar-speak').disabled = !radarSpeech || !('speechSynthesis' in window) ||
      !('SpeechSynthesisUtterance' in window);
  }

  const reactorSvg = reactor.querySelector('.hud-radar-svg');
  const reactorButton = reactor.querySelector('.insignia');
  const ringSpeeds = [
    ['.hud-spin-slow', .0054], ['.hud-spin-reverse', -.009], ['.hud-spin-fast', .0147]
  ];
  const reactorRings = ringSpeeds.flatMap(([selector, speed]) =>
    Array.from(reactorSvg.querySelectorAll(selector), ring => ({ ring, speed })));
  for (const { ring } of reactorRings) {
    ring.style.animation = 'none';
    ring.style.transformBox = 'view-box';
    ring.style.transformOrigin = '50% 50%';
  }
  reactorSvg.style.transformBox = 'view-box';
  reactorSvg.style.transformOrigin = '50% 50%';
  reactorButton.style.transform = 'none';
  let layoutDirty = true;
  let wasVisible = false;
  let circuits = [];
  let busPath = new Path2D(), branchPath = new Path2D();

  function layoutCircuits() {
    const bounds = workspace.getBoundingClientRect();
    const center = core.getBoundingClientRect();
    const [left, right] = monthBlocks.map(block => block.getBoundingClientRect());
    busPath = new Path2D();
    branchPath = new Path2D();
    circuits = [];
    if (left.right > center.left || right.left < center.right) return;

    function addCircuit(path, points, color, offset, pulses) {
      const relative = points.map(([x, y]) => [x - bounds.left, y - bounds.top]);
      const segments = [];
      let length = 0;
      path.moveTo(...relative[0]);
      for (let i = 1; i < relative.length; i++) {
        const [x, y] = relative[i - 1];
        const [nextX, nextY] = relative[i];
        const dx = nextX - x, dy = nextY - y;
        const size = Math.hypot(dx, dy);
        if (!size) continue;
        path.lineTo(nextX, nextY);
        segments.push({ x, y, dx, dy, length: size });
        length += size;
      }
      if (length) circuits.push({ segments, length, color, offset, pulses });
    }

    const bend = Math.min(18, center.height * .09);
    monthBlocks.forEach((block, side) => {
      const direction = side === 0 ? -1 : 1;
      const busX = side === 0 ? center.left - 7 : center.right + 7;
      const top = center.top + 5, bottom = center.bottom - 5;
      addCircuit(busPath, [
        [busX - direction * bend, top], [busX, top + bend],
        [busX, bottom - bend], [busX - direction * bend, bottom]
      ], '#38BDF8', side * .36, 2);

      Array.from(block.children).forEach((card, index) => {
        const rect = card.getBoundingClientRect();
        const rowStart = Math.floor(index / 2) * 2;
        const near = (side === 0 ? block.children[rowStart + 1] : block.children[rowStart]).getBoundingClientRect();
        const nearEdge = side === 0 ? near.right : near.left;
        const terminal = rect.left + rect.width / 2;
        // Route under the month header, with staggered exits from each bus.
        const lane = rect.top + 2 + (index % 2) * 7;
        const startY = Math.min(bottom - bend, Math.max(top + bend, lane + 20));
        const elbowX = nearEdge + direction * Math.abs(startY - lane);
        addCircuit(branchPath, [
          [busX, startY], [nearEdge, startY], [elbowX, lane],
          [terminal, lane], [terminal, rect.top + 21]
        ], '#FF1E1E', (side * 6 + index) * .13, 1);
      });
    });
  }

  function pointOnCircuit(circuit, distance) {
    for (const segment of circuit.segments) {
      if (distance <= segment.length) {
        const ratio = distance / segment.length;
        return [segment.x + segment.dx * ratio, segment.y + segment.dy * ratio];
      }
      distance -= segment.length;
    }
    return null;
  }

  function drawPulse(circuit, distance) {
    const ctx = circuitContext;
    const head = pointOnCircuit(circuit, distance);
    const tail = pointOnCircuit(circuit, Math.max(0, distance - 42));
    if (!head || !tail) return;
    const gradient = ctx.createLinearGradient(...tail, ...head);
    gradient.addColorStop(0, circuit.color + '00');
    gradient.addColorStop(1, circuit.color);
    ctx.strokeStyle = gradient;
    ctx.lineWidth = circuit.pulses === 2 ? 3 : 2;
    ctx.beginPath();
    ctx.moveTo(...tail);
    let pivot = 0;
    for (const segment of circuit.segments) {
      pivot += segment.length;
      if (pivot > Math.max(0, distance - 42) && pivot < distance) {
        ctx.lineTo(segment.x + segment.dx, segment.y + segment.dy);
      }
    }
    ctx.lineTo(...head);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(...head, circuit.pulses === 2 ? 3.5 : 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  function paintCircuits(now) {
    const ctx = circuitContext;
    ctx.clearRect(0, 0, circuitCanvas.width, circuitCanvas.height);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.lineWidth = 1.4;
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(180, 20, 20, 0.45)';
    ctx.stroke(branchPath);
    ctx.shadowColor = '#38BDF8';
    ctx.shadowBlur = 8;
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#38BDF8';
    ctx.stroke(busPath);
    ctx.shadowBlur = 14;
    for (const circuit of circuits) {
      ctx.shadowColor = circuit.color;
      ctx.fillStyle = circuit.pulses === 2 ? '#fff' : circuit.color;
      const progress = (now * 0.00016 + circuit.offset) % 1;
      drawPulse(circuit, progress * circuit.length);
      if (circuit.pulses === 2) drawPulse(circuit, ((progress + .5) % 1) * circuit.length);
    }
    ctx.shadowBlur = 0;
  }

  function tick(now) {
    requestAnimationFrame(tick);
    if (document.hidden || workspace.hidden || !workspace.offsetWidth || !workspace.offsetHeight) {
      wasVisible = false;
      return;
    }

    const resized = circuitCanvas.width !== workspace.offsetWidth || circuitCanvas.height !== workspace.offsetHeight;
    if (resized) {
      circuitCanvas.width = workspace.offsetWidth;
      circuitCanvas.height = workspace.offsetHeight;
    }
    if (circuitContext && (resized || layoutDirty || !wasVisible)) layoutCircuits();
    const angle = (now * 0.008) % 360;
    reactorSvg.style.transform = 'rotate(' + angle + 'deg)';
    for (const { ring, speed } of reactorRings) {
      ring.style.transform = 'rotate(' + ((now * speed) % 360) + 'deg)';
    }
    if (circuitContext) paintCircuits(now);
    layoutDirty = false;
    wasVisible = true;
  }

  const circuitObserver = new ResizeObserver(() => { layoutDirty = true; });
  circuitObserver.observe(calendar);
  circuitObserver.observe(reactor);
  reactorButton.addEventListener('click', () => byId('loja-open-radar').click());
  requestAnimationFrame(tick);

  function renderMonth(year, index, counts, today) {
    const first = new Date(year, index, 1);
    const totalDays = new Date(year, index + 1, 0).getDate();
    const card = document.createElement('section');
    card.className = 'loja-month-card';
    const heading = document.createElement('h2');
    const title = document.createElement('button');
    title.type = 'button';
    title.dataset.month = index;
    title.textContent = monthName.format(first);
    title.setAttribute('aria-haspopup', 'dialog');
    heading.append(title);
    const days = document.createElement('div');
    days.className = 'loja-month-days';
    for (const label of ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']) {
      const weekday = document.createElement('span');
      weekday.textContent = label[0];
      weekday.className = 'loja-weekday';
      weekday.setAttribute('aria-hidden', 'true');
      days.append(weekday);
    }
    const prefix = dateKey(first).slice(0, 7);
    for (let day = 1; day <= totalDays; day++) {
      const key = prefix + '-' + pad(day);
      const count = counts.get(key);
      const cell = document.createElement(count ? 'button' : 'span');
      cell.textContent = day;
      if (day === 1) cell.style.gridColumnStart = first.getDay() + 1;
      if (key === today) cell.setAttribute('aria-current', 'date');
      if (count) {
        cell.type = 'button';
        cell.className = 'has-products';
        cell.dataset.date = key;
        cell.setAttribute('aria-haspopup', 'dialog');
        cell.setAttribute('aria-label', shortDate(key) + ' · ' + count + (count === 1 ? ' produto' : ' produtos'));
        const badge = document.createElement('span');
        badge.className = 'loja-day-count';
        badge.textContent = count;
        badge.setAttribute('aria-hidden', 'true');
        cell.append(badge);
      }
      days.append(cell);
    }
    card.classList.toggle('has-products', Boolean(days.querySelector('.has-products')));
    card.append(heading, days);
    return card;
  }

  function render() {
    const now = new Date();
    radar(now);
    const year = month.getFullYear(), yearPrefix = year + '-';
    byId('loja-year').textContent = year;
    byId('loja-year-prev').disabled = year <= 1000;
    byId('loja-year-next').disabled = year >= 9999;
    const counts = new Map();
    for (const event of events) {
      if (event.date.startsWith(yearPrefix)) counts.set(event.date, (counts.get(event.date) || 0) + 1);
    }
    const today = dateKey(now);
    const cards = months.map((_, index) => renderMonth(year, index, counts, today));
    monthBlocks[0].replaceChildren(...cards.slice(0, 6));
    monthBlocks[1].replaceChildren(...cards.slice(6));
    layoutDirty = true;
    renderProducts();
    if (catalogDialog.open) renderCatalog();
  }

  function monthProducts() {
    const monthKey = dateKey(month).slice(0, 7);
    return events.filter(event => (selectedDate ? event.date === selectedDate : event.date.startsWith(monthKey))).sort(sorted);
  }

  function renderProducts() {
    const visible = monthProducts();
    byId('loja-list-title').textContent = selectedDate ? 'Produtos do dia ' + shortDate(selectedDate) :
      'Produtos do mês · ' + monthTitle.format(month);
    byId('loja-clear-day').hidden = !selectedDate;
    list.replaceChildren(...visible.map(event => renderEvent(event)));
    const empty = byId('loja-event-empty');
    empty.hidden = visible.length > 0;
  }

  function renderEvent(event, showYear = false, inCatalog = false) {
    const item = document.createElement('li');
    const heading = document.createElement('strong'), date = document.createElement('time');
    heading.textContent = cleanProduct(event.product);
    date.className = 'loja-product-date';
    date.dateTime = event.date;
    date.textContent = shortDate(event.date) + (showYear ? '/' + event.date.slice(0, 4) : '');
    item.className = 'loja-product';
    item.dataset.eventId = event.id;
    const row = document.createElement('div');
    row.className = 'loja-product-row';
    const hasPhoto = validPhoto(event.imageData);
    const thumbnail = document.createElement(hasPhoto ? 'button' : 'span');
    thumbnail.className = 'loja-product-thumbnail';
    if (hasPhoto) {
      thumbnail.type = 'button';
      thumbnail.dataset.eventAction = 'preview';
      thumbnail.setAttribute('aria-label', 'Ampliar foto de ' + heading.textContent);
      const image = document.createElement('img');
      image.src = event.imageData;
      image.alt = '';
      image.loading = 'lazy';
      thumbnail.append(image);
    } else {
      thumbnail.textContent = '📦';
      thumbnail.setAttribute('aria-hidden', 'true');
    }
    if (inCatalog) {
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'loja-select-cb';
      checkbox.checked = catalogSelection.has(event.id);
      checkbox.setAttribute('aria-label', 'Selecionar ' + heading.textContent + ', validade ' + date.textContent);
      row.append(checkbox);
    }
    row.append(thumbnail, date, heading);
    item.append(row);
    const notes = [...new Set([cleanNote(event.note), cleanNote(event.promoNote)].filter(Boolean))];
    if (event.monthlyValidity && !notes.length) notes.push('Validade mensal');
    if (notes.length) {
      const note = document.createElement('p');
      note.className = 'loja-product-note';
      note.textContent = notes.join(' · ');
      item.append(note);
    }
    const actions = document.createElement('div');
    const promote = document.createElement('button'), remove = document.createElement('button');
    promote.type = remove.type = 'button';
    actions.className = 'loja-product-actions';
    promote.textContent = '✅ Promoção';
    promote.setAttribute('aria-pressed', String(event.status === 'promotion'));
    promote.dataset.eventAction = 'promotion';
    remove.textContent = '🗑';
    remove.title = 'Excluir produto';
    remove.setAttribute('aria-label', 'Excluir ' + event.product + ' de ' + shortDate(event.date));
    remove.dataset.eventAction = 'delete';
    const photo = document.createElement('button');
    photo.type = 'button';
    photo.textContent = '📷 Foto';
    photo.dataset.eventAction = 'photo';
    photo.setAttribute('aria-label', 'Adicionar ou trocar foto de ' + heading.textContent);
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = '✏️ Editar';
    edit.dataset.eventAction = 'edit';
    edit.setAttribute('aria-label', 'Editar ' + heading.textContent);
    edit.setAttribute('aria-haspopup', 'dialog');
    actions.append(edit, photo);
    if (inCatalog) {
      const group = document.createElement('button');
      group.type = 'button';
      group.textContent = '📲 Grupo';
      group.title = 'Copiar foto e texto para colar no grupo do WhatsApp';
      group.dataset.eventAction = 'group';
      actions.append(group);
    }
    actions.append(promote, remove);
    item.append(actions);
    return item;
  }

  function splitColumns(line, delimiter) {
    const columns = [];
    let value = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"' && (quoted || !value.trim())) {
        if (quoted && line[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = !quoted;
        }
      } else if (char === delimiter && !quoted) {
        columns.push(value.trim());
        value = '';
      } else {
        value += char;
      }
    }
    columns.push(value.trim());
    return columns;
  }

  function normalizeFileRows(text) {
    const cleanCell = value => value.trim().replace(/^(\*{1,2}|__|\x60)(.+)\1$/u, '$2').trim();
    return text.replace(/^\uFEFF/, '').split(/\r\n?|\n/).map(rawLine => {
      const line = cleanLine(rawLine).replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)/u, '');
      const plain = line.replace(/(\*{2}|__|\x60)(.+?)\1/gu, '$2');
      for (const delimiter of ['\t', ';', '|', ',']) {
        const fields = splitColumns(plain, delimiter).map(cleanCell).filter(Boolean);
        const dateIndex = fields.findIndex(value => findDate(value)?.[0] === value);
        if (fields.length < 2 || dateIndex < 0) continue;
        const [date] = fields.splice(dateIndex, 1);
        const [product, ...details] = fields;
        const note = details.join(delimiter === ',' ? ', ' : ' · ');
        return date + ' - ' + product + (note ? ' (' + note + ')' : '');
      }
      return cleanCell(plain);
    }).join('\n');
  }

  function pdfPageLines(items) {
    const lines = [];
    for (const item of items) {
      if (typeof item.str !== 'string' || !item.str.trim()) continue;
      const [, , , , x, y] = item.transform;
      const height = Math.abs(item.height || item.transform[3] || 8);
      let row = lines.find(line => Math.abs(line.y - y) < Math.max(2, height * .22));
      if (!row) {
        row = { y, cells: [] };
        lines.push(row);
      }
      row.cells.push({ x, end: x + item.width, height, text: item.str });
    }
    return lines.sort((a, b) => b.y - a.y).map(row => {
      const cells = row.cells.sort((a, b) => a.x - b.x);
      return cells.map((cell, index) => {
        if (index === 0) return cell.text.trim();
        const gap = cell.x - cells[index - 1].end;
        return (gap > Math.max(9, cell.height * 1.1) ? '\t' : ' ') + cell.text.trim();
      }).join('');
    }).join('\n');
  }

  async function readLojaPdf(file) {
    const pdfRoot = new URL('./vendor/pdfjs/', document.baseURI);
    const pdfjs = await import(new URL('pdf.min.mjs', pdfRoot).href);
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', pdfRoot).href;
    const task = pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      cMapUrl: new URL('cmaps/', pdfRoot).href,
      cMapPacked: true,
      standardFontDataUrl: new URL('standard_fonts/', pdfRoot).href,
      wasmUrl: new URL('wasm/', pdfRoot).href,
      iccUrl: new URL('iccs/', pdfRoot).href
    });
    try {
      const pdf = await task.promise;
      const pages = [];
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        try {
          pages.push(pdfPageLines((await page.getTextContent()).items));
        } finally {
          page.cleanup();
        }
      }
      const text = pages.join('\n');
      if (!text.trim()) throw new Error('PDF sem texto selecionável. Use um PDF com texto, CSV, TXT ou MD.');
      return text;
    } finally {
      await task.destroy();
    }
  }

  function renderFiles() {
    const files = loadList(FILES_KEY);
    attachmentList.replaceChildren(...files.map(file => {
      const item = document.createElement('li');
      item.textContent = '✅ ' + file.name + ' — ' + file.count +
        (file.count === 1 ? ' produto/data assimilado' : ' produtos/datas assimilados');
      return item;
    }));
    attachmentList.hidden = !files.length;
  }
  window.jarvisRefreshLojaFiles = renderFiles;

  window.jarvisAssimilateLojaFile = async file => {
    const format = /\.(pdf|csv|txt|md)$/i.exec(file?.name)?.[1].toLowerCase();
    if (!format) throw new Error('Selecione um arquivo PDF, CSV, TXT ou MD.');
    const name = file.name.replace(/[\r\n\u0000-\u001F]+/gu, ' ').trim();
    const extractedText = normalizeFileRows(format === 'pdf' ? await readLojaPdf(file) : await file.text());
    return queueCalendar(async () => {
      const { entries, rules, skipped } = readNotepad(extractedText);
      const previousFiles = loadList(FILES_KEY);
      const files = previousFiles.filter(item => fileSource(item.name) !== fileSource(name));
      const known = files.length !== previousFiles.length;
      if (!entries.size && (skipped || !known)) throw new Error('Nenhum produto com data válida foi encontrado.');
      const sections = notepadSections(localStorage.getItem(NOTEPAD_KEY) || '');
      const lines = [...entries.values()].map(item =>
        (item.monthlyValidity ? item.date.slice(5, 7) : shortDate(item.date)) + '/' + item.date.slice(0, 4) +
        ' - ' + item.product + (item.note ? ' (' + item.note + ')' : '')
      );
      const addedToNotepad = lines.length;
      for (const [date, rule] of rules) {
        lines.push('Regra ' + shortDate(date) + '/' + date.slice(0, 4) + ': ' + rule);
      }
      const result = await parseLojaNotepad(extractedText, { appendMode: true, sourceFile: name });
      const blocks = sections.filter(section => !section.name || fileSource(section.name) !== fileSource(name))
        .map(section => [section.heading, ...section.lines].filter((line, i) => i || line).join('\n').trim())
        .filter(Boolean);
      blocks.push(['--- Arquivo assimilado: ' + name + ' ---', ...lines].join('\n'));
      const next = blocks.join('\n\n');
      localStorage.setItem(NOTEPAD_KEY, next);
      noteField.value = next;
      files.unshift({ name, count: result.matched });
      localStorage.setItem(FILES_KEY, JSON.stringify(files));
      renderFiles();
      return { ...result, name, addedToNotepad };
    });
  };

  attachmentButton.addEventListener('click', () => attachmentInput.click());
  attachmentInput.addEventListener('change', async () => {
    const files = Array.from(attachmentInput.files);
    if (!files.length) return;
    attachmentButton.disabled = true;
    const summaries = [];
    try {
      for (const file of files) {
        attachmentStatus.textContent = 'Lendo ' + file.name + '…';
        try {
          const result = await window.jarvisAssimilateLojaFile(file);
          summaries.push(result.name + ' — ' + result.message);
        } catch (error) {
          summaries.push(file.name + ': ' + (error?.message || 'Não foi possível ler o arquivo.'));
        }
      }
      attachmentStatus.textContent = summaries.join(' ');
    } finally {
      attachmentInput.value = '';
      attachmentButton.disabled = false;
    }
  });

  noteField.value = localStorage.getItem(NOTEPAD_KEY) || '';
  noteField.addEventListener('input', () => {
    localStorage.setItem(NOTEPAD_KEY, noteField.value);
  });
  byId('loja-sync-notepad').addEventListener('click', syncNotepad);

  function changeYear(delta) {
    month = new Date(month.getFullYear() + delta, month.getMonth(), 1);
    selectedDate = null;
    render();
  }

  const productsDialog = byId('loja-products-dialog');
  const addDialog = byId('loja-add-dialog');
  const formFeedback = byId('loja-form-feedback');
  let productTrigger;
  function openProducts(trigger) {
    productTrigger = trigger;
    renderProducts();
    productsDialog.showModal();
  }

  byId('loja-year-prev').addEventListener('click', () => changeYear(-1));
  byId('loja-year-next').addEventListener('click', () => changeYear(1));
  byId('loja-open-radar').addEventListener('click', () => {
    radar(new Date());
    byId('loja-radar-dialog').showModal();
  });
  byId('loja-open-add').addEventListener('click', () => {
    const today = new Date();
    byId('loja-event-date').value = selectedDate || dateKey(
      month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth() ? today :
        new Date(month.getFullYear(), month.getMonth(), 1));
    formFeedback.textContent = '';
    clearAddPhoto();
    addDialog.showModal();
  });
  byId('loja-open-products').addEventListener('click', event => {
    selectedDate = null;
    openProducts(event.currentTarget);
  });
  for (const button of byId('supplements-calendar-workspace').querySelectorAll('[data-loja-close]')) {
    button.addEventListener('click', () => button.closest('dialog').close());
  }
  productsDialog.addEventListener('close', () => {
    if (productTrigger?.isConnected) return;
    const date = productTrigger?.dataset.date;
    const replacement = date && calendar.querySelector('[data-date="' + date + '"]');
    (replacement || byId('loja-open-products')).focus();
  });
  byId('loja-clear-day').addEventListener('click', () => {
    selectedDate = null;
    renderProducts();
    byId('loja-list-title').focus();
  });
  calendar.addEventListener('click', event => {
    const button = event.target.closest('[data-date],[data-month]');
    if (!button) return;
    selectedDate = button.dataset.date || null;
    const index = selectedDate ? Number(selectedDate.slice(5, 7)) - 1 : Number(button.dataset.month);
    month = new Date(month.getFullYear(), index, 1);
    openProducts(button);
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (addSave.disabled) return;
    const product = byId('loja-event-product').value.trim();
    const date = byId('loja-event-date').value;
    const [year, m, day] = date.split('-').map(Number);
    if (!product || normalizeDate(year, m, day) !== date) {
      formFeedback.textContent = 'Preencha o produto e uma data válida.';
      return;
    }
    const entry = { product, date, note: byId('loja-event-note').value.trim(), status: 'scheduled', source: 'manual' };
    if (addPhotoData) entry.imageData = addPhotoData;
    addingProduct = addSave.disabled = addPhotoButton.disabled = addPhotoRemove.disabled = true;
    try {
      await queueCalendar(async () => {
        const current = loadCalendar();
        if (current.some(item => eventKey(item) === eventKey(entry))) {
          formFeedback.textContent = 'Esse produto já está agendado para ' + shortDate(date) + '.';
          return;
        }
        current.push({ id: crypto.randomUUID(), ...entry });
        month = new Date(year, m - 1, 1);
        selectedDate = null;
        await saveEvents(current);
        form.reset();
        addDialog.close();
        feedback.textContent = product + ' agendado para ' + shortDate(date) + '.';
      });
    } catch (error) {
      formFeedback.textContent = 'Falha ao agendar: ' + error.message;
    } finally {
      addingProduct = addSave.disabled = addPhotoButton.disabled = addPhotoRemove.disabled = false;
    }
  });

  async function handleEventAction(click) {
    const button = click.target.closest('[data-event-action]');
    if (!button) return;
    const { eventAction: action } = button.dataset;
    const id = button.closest('[data-event-id]').dataset.eventId;
    const productList = click.currentTarget;
    const item = loadCalendar().find(event => event.id === id);
    if (item && action === 'edit') {
      openProductEditor(item, productList);
      return;
    }
    if (action === 'group') {
      if (item) await sendCatalogProduct(item);
      return;
    }
    if (item && action === 'photo') {
      photoTarget = { id, list: productList };
      photoInput.click();
      return;
    }
    if (item && action === 'preview') {
      if (!validPhoto(item.imageData)) { render(); return; }
      photoTitle.textContent = cleanProduct(item.product);
      previewImage.src = item.imageData;
      photoDialog.showModal();
      return;
    }
    try {
      await queueCalendar(async () => {
        const current = loadCalendar();
        const entry = current.find(event => event.id === id);
        if (!entry) { render(); return; }
        const deleting = action === 'delete';
        if (!deleting) entry.status = entry.status === 'promotion' ? 'scheduled' : 'promotion';
        await saveEvents(deleting ? current.filter(event => event.id !== id) : current);
        if (deleting) {
          const key = eventKey(entry);
          if (entry.editedFrom || entry.sourceFiles?.length || readNotepad(noteField.value).entries.has(key)) {
            const excluded = new Set([...loadList(EXCLUDED_KEY), key]);
            if (entry.editedFrom) excluded.add(entry.editedFrom);
            localStorage.setItem(EXCLUDED_KEY, JSON.stringify([...excluded]));
          }
          const heading = productList === catalogList ? catalogTitle :
            byId(productList === list ? 'loja-list-title' : 'loja-radar-title');
          heading.focus();
        } else {
          focusEventAction(productList, id, 'promotion');
        }
        feedback.textContent = entry.product + (deleting ? ' foi excluído do calendário.' :
          entry.status === 'promotion' ? ' marcado como em promoção.' : ' marcado como agendado.');
      });
    } catch (error) {
      photoFeedbacks.get(productList).textContent = 'Falha ao alterar o produto: ' + error.message;
    }
  }
  list.addEventListener('click', handleEventAction);
  byId('loja-radar-list').addEventListener('click', handleEventAction);

  function speakLoja(text) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    const message = new SpeechSynthesisUtterance(text);
    message.lang = 'pt-BR';
    const voices = window.speechSynthesis.getVoices().filter(option => /^pt[-_]BR$/i.test(option.lang));
    const voice = voices.find(option => option.localService) || voices[0];
    if (voice) message.voice = voice;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(message);
  }

  byId('loja-radar-speak').addEventListener('click', () => {
    if (radarSpeech) speakLoja(radarSpeech);
  });

  const backupButton = byId('loja-backup');
  const restoreButton = byId('loja-restore');
  const restoreInput = byId('loja-restore-file');
  const backupKeys = [CALENDAR_KEY, NOTEPAD_KEY, FILES_KEY, EXCLUDED_KEY, SHARE_TEMPLATE_KEY];

  const catalogStyles = document.createElement('style');
  catalogStyles.textContent = String.raw`
    #supplements-calendar-workspace .loja-branded-header {
      display: flex; align-items: center; justify-content: space-between; width: 100%;
      flex-wrap: wrap; gap: 6px 12px;
    }
    #supplements-calendar-workspace .loja-branded-title {
      display: flex; align-items: center; flex-wrap: wrap; min-width: 0;
    }
    #loja-app-version {
      margin-left: 10px; padding: 2px 9px; font-size: 11px; font-weight: 800;
      background: #480000; border: 1px solid rgba(255,255,255,.45); border-radius: 999px;
      color: #FFFFFF; letter-spacing: .06em; white-space: nowrap;
    }
    #loja-owner-signature {
      margin-left: auto; font-size: 12px; font-weight: 700; color: #FFFFFF;
      opacity: .9; letter-spacing: .08em; white-space: nowrap;
    }
    #supplements-calendar-workspace #loja-catalog-modal {
      width: min(560px, calc(100% - 24px)); padding: 0; overflow: hidden;
    }
    #loja-catalog-modal .loja-catalog-box {
      display: flex; flex-direction: column; max-height: calc(min(75dvh, 600px) - 2px);
    }
    #loja-catalog-modal header { flex: none; margin: 0; padding: 12px 16px; }
    #loja-catalog-modal .loja-selection-controls {
      display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 6px 10px;
      padding: 0 16px 8px; font-size: 12px;
    }
    #loja-catalog-modal .loja-select-cb {
      flex: none; width: 17px; height: 17px; margin: 0; accent-color: #8A0000; cursor: pointer;
    }
    #supplements-calendar-workspace #loja-batch-send {
      background: #480000; border: 1px solid #FFFFFF; color: #FFFFFF; white-space: normal;
    }
    #loja-catalog-modal .loja-catalog-footer { flex-wrap: wrap; }
    #loja-share-template-dialog {
      background: #050505; color: #FFFFFF; border: 1px solid #480000;
    }
    #loja-share-template-form { display: grid; gap: 8px; }
    #loja-share-template-form label { display: grid; gap: 4px; font-size: 13px; }
    #loja-share-template-form :is(select, input[type="text"]), #loja-share-template-preview {
      box-sizing: border-box; width: 100%; min-width: 0; background: #080808; color: #FFFFFF;
      border: 1px solid #480000; border-radius: 6px; padding: 6px 8px; font: inherit;
    }
    #loja-share-template-form .loja-template-toggle {
      display: flex; align-items: center; gap: 6px;
    }
    #loja-share-template-form input[type="checkbox"] { accent-color: #8A0000; }
    #loja-share-template-preview {
      margin: 4px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 150px; overflow: auto;
    }
    #loja-share-template-stamp-preview {
      margin: 4px 0 0; padding: 4px 8px; background: #480000; overflow-wrap: anywhere;
    }
    #loja-share-template-form button[type="submit"] { justify-self: end; }
    #loja-batch-queue-modal { background: #050505; border: 1px solid #480000; color: #FFFFFF; }
    #loja-batch-queue-modal .loja-queue-product { display: flex; align-items: center; gap: 10px; overflow-wrap: anywhere; }
    #loja-queue-photo { width: 86px; height: 86px; object-fit: contain; flex: none; background: #080808; border: 1px solid #480000; border-radius: 6px; }
    #loja-queue-caption { white-space: pre-wrap; margin: 4px 0; }
    #loja-queue-manual { width: 100%; background: #080808; color: #FFFFFF; border: 1px solid #480000; font: inherit; }
    #loja-batch-queue-modal .loja-queue-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    #supplements-calendar-workspace #loja-queue-send { background: #480000; border-color: #FFFFFF; }
    #loja-batch-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    #loja-batch-photos { list-style: none; margin: 8px 0 0; padding: 0; }
    #loja-batch-photos li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid #480000; }
    #loja-batch-photos strong { flex: 1; min-width: 100px; overflow-wrap: anywhere; }
    #loja-batch-photos .loja-product-thumbnail { width: 44px; height: 44px; }
    #loja-catalog-modal .loja-catalog-body { min-height: 0; overflow: auto; padding: 0 16px; }
    #loja-group-notice {
      flex: none; display: grid; grid-template-columns: minmax(0, 1fr) auto;
      align-items: center; gap: 6px; margin: 0 16px 6px; padding: 6px;
      border: 1px solid #480000; border-radius: 6px; font-size: 12px;
    }
    #loja-group-status { margin: 0; overflow-wrap: anywhere; }
    #loja-group-manual-text {
      grid-column: 1 / -1; width: 100%; background: #050505; color: #FFFFFF;
      border: 1px solid #480000; border-radius: 6px;
    }
    #loja-catalog-modal [hidden] { display: none !important; }
    #loja-catalog-modal .loja-catalog-footer {
      display: flex; flex: none; justify-content: flex-end; align-items: center;
      gap: 8px; padding: 10px 16px; border-top: 1px solid rgba(72, 0, 0, .7); background: #080808;
    }
    #loja-catalog-modal .loja-catalog-icon {
      width: 38px; height: 38px; display: grid; place-items: center; padding: 0;
      background: #050505; border: 1px solid #480000; border-radius: 8px; color: #FFFFFF;
    }
    #loja-catalog-modal .loja-catalog-icon:is(:hover, :focus-visible, [aria-expanded="true"]) {
      background: #480000; border-color: #FFFFFF;
    }
    #loja-catalog-modal .loja-catalog-panel {
      align-self: flex-end; flex: none; width: min(340px, calc(100% - 32px));
      max-height: min(35dvh, 240px); overflow: auto; margin: 6px 16px 8px; padding: 8px;
      background: #050505; border: 1px solid #480000; border-radius: 8px;
    }
    #loja-catalog-filters label { display: grid; gap: 4px; margin: 4px 0 8px; }
    #loja-catalog-modal .loja-catalog-panel :is(input, select, textarea) {
      box-sizing: border-box; width: 100%; color: #FFFFFF; font: inherit; color-scheme: dark;
      background: #050505; border: 1px solid #480000; border-radius: 6px; padding: 6px;
    }
    #loja-catalog-pdf-status { flex: 1; min-width: 0; margin: 0; font-size: 12px; overflow-wrap: anywhere; }
    #loja-catalog-pdf-status:empty { display: none; }
    #loja-add-photo-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    #loja-add-photo-preview { object-fit: cover; border: 1px solid #480000; border-radius: 6px; }
    #loja-add-photo-status { flex-basis: 100%; }
    #loja-open-catalog { grid-column: 1 / -1; }
    #loja-annual-grid #loja-open-catalog {
      background: #050505; color: #FFFFFF; border: 1px solid #480000;
    }
    #loja-annual-grid #loja-open-catalog:is(:hover, :focus-visible) {
      background: #480000; border-color: #FFFFFF;
    }
    #loja-catalog-list { list-style: none; margin: 6px 0 0; padding: 0; }
    #loja-catalog-list li { padding: 9px 0; border-bottom: 1px solid #480000; }
    #supplements-calendar-workspace .loja-product-thumbnail,
    #supplements-calendar-workspace button.loja-product-thumbnail {
      box-sizing: border-box; flex: none; width: 44px; height: 44px;
      min-width: 0; min-height: 0; display: grid; place-items: center;
      overflow: hidden; padding: 0; background: #050505; color: #FFFFFF;
      border: 1px solid #480000; border-radius: 6px;
    }
    .loja-product-thumbnail img { width: 100%; height: 100%; object-fit: cover; }
    #supplements-calendar-workspace .loja-product-actions {
      flex-wrap: wrap; margin-top: 5px; justify-content: flex-end;
    }
    #supplements-calendar-workspace [data-event-action="edit"] {
      background: rgba(72, 0, 0, 0.35); border: 1px solid #480000; color: #FFFFFF;
      border-radius: 6px; padding: 5px 9px; font-size: 12px; cursor: pointer;
    }
    #supplements-calendar-workspace #loja-edit-modal {
      background: #050505; border: 1px solid #480000; color: #FFFFFF;
    }
    #loja-edit-form, #loja-edit-form label { display: grid; gap: 6px; }
    #loja-edit-form { gap: 10px; }
    #loja-edit-form input {
      box-sizing: border-box; width: 100%; min-width: 0; padding: 8px;
      background: #050505; color: #FFFFFF; border: 1px solid #480000;
      border-radius: 6px; font: inherit; color-scheme: dark;
    }
    #loja-edit-form input:focus-visible { outline: 2px solid #FFFFFF; }
    #loja-edit-save { justify-self: start; }
    #loja-edit-feedback { margin: 0; font-size: 12px; }
    #supplements-calendar-workspace #loja-photo-preview {
      width: min(860px, calc(100vw - 24px)); max-height: calc(100dvh - 24px);
    }
    #loja-photo-tools {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: center;
      gap: 6px; margin-bottom: 8px;
    }
    #supplements-calendar-workspace #loja-photo-tools button {
      background: #050505; color: #FFFFFF; border: 1px solid #480000;
    }
    #supplements-calendar-workspace #loja-photo-tools button:not(:disabled):is(:hover, :focus-visible) {
      background: #480000; border-color: #FFFFFF;
    }
    #loja-photo-zoom-value { min-width: 5ch; text-align: center; font-variant-numeric: tabular-nums; }
    #loja-photo-viewport {
      display: grid; place-items: center; grid-template: minmax(0, 1fr) / minmax(0, 1fr);
      height: min(65dvh, 640px);
      overflow: hidden; background: #050505; border: 1px solid #480000;
      border-radius: 6px; touch-action: none; user-select: none; cursor: zoom-in;
    }
    #loja-photo-viewport.is-zoomed { cursor: grab; }
    #loja-photo-viewport.is-dragging { cursor: grabbing; }
    #loja-preview-image {
      display: block; max-width: 100%; max-height: 100%; object-fit: contain;
      transition: transform 100ms ease-out;
    }
    #loja-photo-viewport.is-dragging #loja-preview-image { transition: none; }
    @media (prefers-reduced-motion: reduce) {
      #loja-preview-image { transition: none; }
    }
    .loja-photo-feedback { margin: 0; font-size: 12px; }
    .loja-photo-feedback:not(:empty) { margin-top: 6px; }
  `;
  document.head.append(catalogStyles);

  const storeTitle = byId('loja-title');
  const storeHeader = storeTitle?.parentElement;
  if (storeHeader && workspace.contains(storeTitle) && !byId('loja-app-version')) {
    storeHeader.classList.add('loja-branded-header');
    const titleGroup = document.createElement('div');
    titleGroup.className = 'loja-branded-title';
    const version = document.createElement('span');
    version.id = 'loja-app-version';
    version.textContent = 'v07.33';
    const signature = document.createElement('span');
    signature.id = 'loja-owner-signature';
    signature.textContent = 'Ass : Fernando Araújo';
    storeTitle.before(titleGroup);
    titleGroup.append(storeTitle, version);
    storeHeader.append(signature);
  }

  const catalogButton = document.createElement('button');
  catalogButton.type = 'button';
  catalogButton.id = 'loja-open-catalog';
  catalogButton.className = 'loja-hud-btn';
  catalogButton.textContent = '📋 Catálogo Geral';
  catalogButton.setAttribute('aria-haspopup', 'dialog');
  catalogButton.setAttribute('aria-controls', 'loja-catalog-modal');
  restoreButton.after(catalogButton);

  workspace.insertAdjacentHTML('beforeend', `
    <dialog id="loja-catalog-modal" class="loja-dialog" aria-labelledby="loja-catalog-title">
      <div class="loja-catalog-box">
        <header>
          <h2 id="loja-catalog-title" tabindex="-1">Catálogo de Produtos</h2>
          <button type="button" data-loja-catalog-close aria-label="Fechar catálogo" autofocus>✕</button>
        </header>
        <div class="loja-selection-controls">
          <button type="button" id="loja-catalog-select-all" aria-pressed="false">☑️ Selecionar Todos</button>
          <span id="loja-catalog-selected-count" role="status">0 selecionados</span>
          <button type="button" id="loja-catalog-clear" hidden>✖ Desmarcar</button>
          <button type="button" id="loja-catalog-delete" hidden>🗑 Excluir Selecionados</button>
          <span id="loja-catalog-batch-status" role="status"></span>
        </div>
        <div id="loja-group-notice" hidden>
          <p id="loja-group-status" role="status"></p>
          <button type="button" id="loja-group-copy-text" hidden>📋 Copiar Texto</button>
          <textarea id="loja-group-manual-text" aria-label="Legenda para copiar" rows="2" readonly hidden></textarea>
        </div>
        <div class="loja-catalog-body">
          <p id="loja-catalog-empty" role="status" hidden></p>
          <ul id="loja-catalog-list"></ul>
        </div>
        <section id="loja-catalog-search-panel" class="loja-catalog-panel" aria-label="Pesquisa de produtos" hidden>
          <input type="search" id="loja-catalog-search" aria-label="Pesquisar produto pelo nome"
            placeholder="Pesquisar produto pelo nome…">
        </section>
        <section id="loja-catalog-filters" class="loja-catalog-panel" aria-label="Filtros de produtos" hidden>
          <label>Mês<select id="loja-filter-month"><option value="">Todos os meses</option></select></label>
          <label>Ordenação<select id="loja-filter-sort">
            <option value="date">Data de Validade</option>
            <option value="alpha">Ordem Alfabética A–Z</option>
          </select></label>
        </section>
        <footer class="loja-catalog-footer" aria-label="Ações do catálogo">
          <button type="button" id="loja-share-template-open" aria-haspopup="dialog" aria-controls="loja-share-template-dialog">✏️ Texto</button>
          <button type="button" id="loja-batch-send" hidden>📲 Enviar Selecionados (0)</button>
          <p id="loja-catalog-pdf-status" role="status"></p>
          <button type="button" class="loja-catalog-icon" id="loja-share-group-btn"
            title="Gerar PDF dos produtos filtrados" aria-label="Gerar PDF dos produtos filtrados">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
              stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M22 2 9 15M22 2l-6 20-7-7-7-7z"/>
            </svg>
          </button>
          <button type="button" class="loja-catalog-icon" id="loja-catalog-filter-btn"
            title="Filtrar por mês e ordenação" aria-label="Filtrar por mês e ordenação"
            aria-expanded="false" aria-controls="loja-catalog-filters">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
              stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 4h18l-7 8v6l-4 2v-8z"/>
            </svg>
          </button>
          <button type="button" class="loja-catalog-icon" id="loja-catalog-search-btn"
            title="Pesquisar produto por nome" aria-label="Pesquisar produto por nome"
            aria-expanded="false" aria-controls="loja-catalog-search-panel">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
              stroke-linecap="round" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>
            </svg>
          </button>
        </footer>
      </div>
    </dialog>
    <dialog id="loja-share-template-dialog" class="loja-dialog" aria-labelledby="loja-share-template-title">
      <header>
        <h2 id="loja-share-template-title">Legenda da foto</h2>
        <button type="button" id="loja-share-template-close" aria-label="Fechar editor de legenda">✕</button>
      </header>
      <form id="loja-share-template-form">
        <label>Estilo da legenda na foto
          <select id="loja-share-template-mode" autofocus>
            <option value="full_date_short_year" selected>Só a Data Completa (ex: 03/02/27)</option>
            <option value="short_date">Só a Data Curta (ex: 03/02)</option>
            <option value="date_and_name">Data + Nome (ex: 03/02/27 — ZMA - Adaptogen)</option>
            <option value="custom">Mensagem Completa (Cabeçalho + Itens + Rodapé)</option>
          </select>
        </label>
        <label>Cabeçalho opcional<input type="text" id="loja-share-template-header"></label>
        <label>Rodapé opcional<input type="text" id="loja-share-template-footer"></label>
        <label class="loja-template-toggle"><input type="checkbox" id="loja-share-template-strip"> Remover prefixo de quantidade (ex: 01 Unid -, 02 Unid -)</label>
        <section aria-labelledby="loja-share-template-preview-title">
          <strong id="loja-share-template-preview-title">Pré-visualização da legenda</strong>
          <pre id="loja-share-template-preview" aria-live="polite"></pre>
          <p id="loja-share-template-stamp-preview" hidden></p>
        </section>
        <p id="loja-share-template-status" role="status" hidden></p>
        <button type="submit">Salvar Modelo</button>
      </form>
    </dialog>
    <dialog id="loja-batch-queue-modal" class="loja-dialog" aria-labelledby="loja-queue-title">
      <header>
        <h2 id="loja-queue-title">Envio sequencial</h2>
        <button type="button" id="loja-queue-close" aria-label="Fechar fila" autofocus>✕</button>
      </header>
      <p id="loja-queue-progress" role="status"></p>
      <div class="loja-queue-product">
        <img id="loja-queue-photo" alt="" hidden>
        <div><strong id="loja-queue-name"></strong><p id="loja-queue-caption"></p></div>
      </div>
      <p id="loja-queue-status" role="status"></p>
      <textarea id="loja-queue-manual" aria-label="Legenda para copiar" rows="3" readonly hidden></textarea>
      <div class="loja-queue-actions">
        <button type="button" id="loja-queue-send"></button>
        <button type="button" id="loja-queue-skip">⏭ Pular</button>
        <button type="button" id="loja-queue-copy-caption">📋 Copiar legenda</button>
        <button type="button" id="loja-queue-send-all">⚡ Enviar Todos de Uma Vez</button>
      </div>
    </dialog>
    <dialog id="loja-batch-dialog" class="loja-dialog" aria-labelledby="loja-batch-title">
      <header>
        <h2 id="loja-batch-title">Enviar selecionados</h2>
        <button type="button" id="loja-batch-close" aria-label="Fechar envio em lote" autofocus>✕</button>
      </header>
      <p id="loja-batch-feedback" role="status"></p>
      <div id="loja-batch-actions">
        <button type="button" id="loja-batch-copy-grid">🖼 Copiar Imagem Única (Grade com Todos)</button>
      </div>
      <ul id="loja-batch-photos"></ul>
    </dialog>
    <dialog id="loja-photo-preview" class="loja-dialog" aria-labelledby="loja-photo-title">
      <header>
        <h2 id="loja-photo-title">Foto do produto</h2>
        <button type="button" data-loja-catalog-close aria-label="Fechar foto" autofocus>✕</button>
      </header>
      <div id="loja-photo-tools" role="group" aria-label="Zoom da foto">
        <button type="button" id="loja-photo-zoom-out" aria-label="Diminuir zoom" disabled>−</button>
        <output id="loja-photo-zoom-value" aria-label="Nível de zoom" aria-live="off">100%</output>
        <button type="button" id="loja-photo-zoom-in" aria-label="Aumentar zoom">+</button>
        <button type="button" id="loja-photo-zoom-reset">Resetar</button>
      </div>
      <div id="loja-photo-viewport">
        <img id="loja-preview-image" alt="Foto ampliada do produto" draggable="false">
      </div>
    </dialog>
    <dialog id="loja-edit-modal" class="loja-dialog" aria-labelledby="loja-edit-title">
      <header>
        <h2 id="loja-edit-title">Editar produto</h2>
        <button type="button" id="loja-edit-close" aria-label="Fechar editor">✕</button>
      </header>
      <form id="loja-edit-form">
        <label>Produto / Quantidade<input id="loja-edit-product" type="text" required autofocus></label>
        <label>Data de Validade<input id="loja-edit-date" type="date" min="1000-01-01" max="9999-12-31" required></label>
        <label>Observação / Promoção<input id="loja-edit-note" type="text"></label>
        <button type="submit" id="loja-edit-save" class="loja-primary">💾 Salvar Alterações</button>
        <p id="loja-edit-feedback" role="status"></p>
      </form>
    </dialog>
    <input id="loja-product-photo-input" type="file" accept="image/*" capture="environment" hidden>
  `);
  byId('loja-event-note').closest('label').insertAdjacentHTML('afterend', `
    <div id="loja-add-photo-controls">
      <input type="file" id="loja-add-photo-input" accept="image/*" capture="environment" hidden>
      <button type="button" id="loja-add-photo-btn">📷 Anexar / Tirar Foto</button>
      <img id="loja-add-photo-preview" width="44" height="44" alt="Foto para o novo produto" hidden>
      <button type="button" id="loja-add-photo-remove" hidden>Remover foto</button>
      <p id="loja-add-photo-status" class="loja-photo-feedback" role="status"></p>
    </div>
  `);
  const catalogDialog = byId('loja-catalog-modal');
  const catalogTitle = byId('loja-catalog-title');
  const catalogList = byId('loja-catalog-list');
  const catalogSearch = byId('loja-catalog-search');
  const catalogEmpty = byId('loja-catalog-empty');
  const photoDialog = byId('loja-photo-preview');
  const photoTitle = byId('loja-photo-title');
  const previewImage = byId('loja-preview-image');
  const photoInput = byId('loja-product-photo-input');
  const nameCollator = new Intl.Collator('pt-BR', { sensitivity: 'base' });
  let photoTarget;

  const catalogSelectAll = byId('loja-catalog-select-all');
  const catalogSelectedCount = byId('loja-catalog-selected-count');
  const batchSend = byId('loja-batch-send');
  const catalogBatchStatus = byId('loja-catalog-batch-status');
  const catalogSelection = new Set();
  let visibleCatalogIds = [];
  let busyBatch = false;

  const catalogClear = byId('loja-catalog-clear');
  const catalogDelete = byId('loja-catalog-delete');

  function updateCatalogSelection() {
    const count = catalogSelection.size;
    const allVisible = visibleCatalogIds.length > 0 && visibleCatalogIds.every(id => catalogSelection.has(id));
    catalogSelectAll.disabled = !visibleCatalogIds.length;
    catalogSelectAll.textContent = allVisible ? '☑️ Desmarcar Todos' : '☑️ Selecionar Todos';
    catalogSelectAll.setAttribute('aria-pressed', String(allVisible));
    catalogSelectedCount.textContent = count + (count === 1 ? ' selecionado' : ' selecionados');
    batchSend.hidden = count === 0;
    catalogClear.hidden = catalogDelete.hidden = count === 0;
    catalogDelete.textContent = '🗑 Excluir Selecionados (' + count + ')';
    batchSend.disabled = busyBatch;
    batchSend.textContent = '📲 Enviar Selecionados (' + count + ')';
  }

  catalogList.addEventListener('change', change => {
    const checkbox = change.target;
    if (!checkbox.matches('.loja-select-cb')) return;
    const id = checkbox.closest('[data-event-id]').dataset.eventId;
    if (checkbox.checked) catalogSelection.add(id);
    else catalogSelection.delete(id);
    updateCatalogSelection();
  });
  catalogSelectAll.addEventListener('click', () => {
    const allVisible = visibleCatalogIds.every(id => catalogSelection.has(id));
    for (const id of visibleCatalogIds) {
      if (allVisible) catalogSelection.delete(id);
      else catalogSelection.add(id);
    }
    renderCatalog();
  });

  catalogClear.addEventListener('click', () => {
    catalogSelection.clear();
    catalogBatchStatus.textContent = '';
    renderCatalog();
    catalogTitle.focus();
  });
  catalogDelete.addEventListener('click', async () => {
    const ids = new Set(catalogSelection);
    const chosen = loadCalendar().filter(item => ids.has(item.id));
    if (!chosen.length || busyBatch) return;
    const names = chosen.slice(0, 5).map(item => '• ' + cleanProduct(item.product)).join('\n');
    const rest = chosen.length > 5 ? '\n… e mais ' + (chosen.length - 5) : '';
    if (!window.confirm('Excluir ' + chosen.length + ' produto(s) do calendário, junto com as fotos?\n\n' +
        names + rest + '\n\nEssa ação não pode ser desfeita.')) return;
    catalogDelete.disabled = true;
    try {
      await queueCalendar(async () => {
        const current = loadCalendar();
        const removed = current.filter(item => ids.has(item.id));
        await saveEvents(current.filter(item => !ids.has(item.id)));
        // Mesma regra da exclusão individual: não deixa as notas recriarem o produto.
        const noted = readNotepad(noteField.value).entries;
        const excluded = new Set(loadList(EXCLUDED_KEY));
        for (const item of removed) {
          const key = eventKey(item);
          if (item.editedFrom || item.sourceFiles?.length || noted.has(key)) {
            excluded.add(key);
            if (item.editedFrom) excluded.add(item.editedFrom);
          }
        }
        localStorage.setItem(EXCLUDED_KEY, JSON.stringify([...excluded]));
        catalogBatchStatus.textContent = removed.length + ' produto(s) excluído(s).';
        catalogTitle.focus();
      });
    } catch (error) {
      catalogBatchStatus.textContent = 'Falha ao excluir: ' + error.message;
    } finally {
      catalogDelete.disabled = false;
    }
  });

  function filteredProducts(query, allMonths = false) {
    const monthKey = !allMonths && filterMonth.value ? month.getFullYear() + '-' + filterMonth.value : '';
    const today = dateKey(new Date());
    const byName = (a, b) => nameCollator.compare(cleanProduct(a.product), cleanProduct(b.product)) || sorted(a, b);
    const byExpiry = (a, b) => {
      const aExpired = a.date < today, bExpired = b.date < today;
      return Number(aExpired) - Number(bExpired) ||
        (aExpired ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)) || byName(a, b);
    };
    return events.filter(item => (!monthKey || item.date.startsWith(monthKey)) &&
      searchKey(cleanProduct(item.product)).includes(query))
      .sort(filterSort.value === 'alpha' ? byName : byExpiry);
  }

  function renderCatalog() {
    const query = searchKey(catalogSearch.value);
    const filtered = filteredProducts(query);
    catalogTitle.textContent = 'Catálogo de Produtos (' +
      (query || filterMonth.value ? filtered.length + ' de ' : '') + events.length + ')';
    catalogEmpty.hidden = filtered.length > 0;
    catalogEmpty.textContent = query || filterMonth.value ? 'Nenhum produto encontrado.' : 'Nenhum produto cadastrado.';
    const existingIds = new Set(events.map(item => item.id));
    for (const id of catalogSelection) {
      if (!existingIds.has(id)) catalogSelection.delete(id);
    }
    visibleCatalogIds = filtered.map(item => item.id);
    catalogList.replaceChildren(...filtered.map(item => renderEvent(item, true, true)));
    updateCatalogSelection();
  }

  catalogButton.addEventListener('click', () => {
    events = loadCalendar();
    showCatalogPanel(null);
    renderCatalog();
    catalogDialog.showModal();
  });
  catalogSearch.addEventListener('input', renderCatalog);
  catalogList.addEventListener('click', handleEventAction);
  for (const dialog of [catalogDialog, photoDialog]) {
    dialog.querySelector('[data-loja-catalog-close]').addEventListener('click', () => dialog.close());
  }
  const photoViewport = byId('loja-photo-viewport');
  const zoomOut = byId('loja-photo-zoom-out');
  const zoomIn = byId('loja-photo-zoom-in');
  const zoomValue = byId('loja-photo-zoom-value');
  let photoScale = 1, photoX = 0, photoY = 0;
  let photoDrag = null;

  function paintPhotoZoom() {
    const maxX = Math.max(0, (previewImage.offsetWidth * photoScale - photoViewport.clientWidth) / 2);
    const maxY = Math.max(0, (previewImage.offsetHeight * photoScale - photoViewport.clientHeight) / 2);
    photoX = Math.max(-maxX, Math.min(maxX, photoX));
    photoY = Math.max(-maxY, Math.min(maxY, photoY));
    previewImage.style.transform = 'translate(' + photoX + 'px, ' + photoY + 'px) scale(' + photoScale + ')';
    photoViewport.classList.toggle('is-zoomed', photoScale > 1);
    zoomValue.value = Math.round(photoScale * 100) + '%';
    zoomOut.disabled = photoScale === 1;
    zoomIn.disabled = photoScale === 5;
  }

  function setPhotoZoom(scale, anchor) {
    const next = Math.max(1, Math.min(5, scale));
    if (next === 1) {
      photoX = photoY = 0;
    } else if (anchor) {
      const bounds = photoViewport.getBoundingClientRect();
      const x = anchor.clientX - (bounds.left + bounds.width / 2);
      const y = anchor.clientY - (bounds.top + bounds.height / 2);
      const ratio = next / photoScale;
      photoX = x - (x - photoX) * ratio;
      photoY = y - (y - photoY) * ratio;
    }
    photoScale = next;
    paintPhotoZoom();
  }

  zoomOut.addEventListener('click', () => setPhotoZoom(photoScale - 0.25));
  zoomIn.addEventListener('click', () => setPhotoZoom(photoScale + 0.25));
  byId('loja-photo-zoom-reset').addEventListener('click', () => setPhotoZoom(1));
  previewImage.addEventListener('load', paintPhotoZoom);
  new ResizeObserver(paintPhotoZoom).observe(photoViewport);

  photoViewport.addEventListener('wheel', event => {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? photoViewport.clientHeight : 1;
    const delta = Math.max(-120, Math.min(120, event.deltaY * unit));
    setPhotoZoom(photoScale * Math.exp(-delta * 0.0025), event);
  }, { passive: false });
  previewImage.addEventListener('dblclick', event => setPhotoZoom(photoScale === 1 ? 2 : 1, event));

  photoViewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 || photoScale === 1 || photoDrag) return;
    photoDrag = { id: event.pointerId, x: event.clientX, y: event.clientY, photoX, photoY };
  });
  photoViewport.addEventListener('pointermove', event => {
    if (photoDrag?.id !== event.pointerId) return;
    if (!photoViewport.hasPointerCapture(event.pointerId)) {
      if (Math.hypot(event.clientX - photoDrag.x, event.clientY - photoDrag.y) < 3) return;
      photoViewport.setPointerCapture(event.pointerId);
      photoViewport.classList.add('is-dragging');
    }
    photoX = photoDrag.photoX + event.clientX - photoDrag.x;
    photoY = photoDrag.photoY + event.clientY - photoDrag.y;
    paintPhotoZoom();
  });
  photoViewport.addEventListener('pointerleave', event => {
    if (!photoViewport.hasPointerCapture(event.pointerId)) endPhotoDrag(event);
  });
  function endPhotoDrag(event) {
    if (!photoDrag || (event && photoDrag.id !== event.pointerId)) return;
    const { id } = photoDrag;
    photoDrag = null;
    photoViewport.classList.remove('is-dragging');
    if (photoViewport.hasPointerCapture(id)) photoViewport.releasePointerCapture(id);
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    photoViewport.addEventListener(type, endPhotoDrag);
  }
  photoDialog.addEventListener('close', () => {
    endPhotoDrag();
    setPhotoZoom(1);
    previewImage.removeAttribute('src');
  });

  const searchButton = byId('loja-catalog-search-btn');
  const searchPanel = byId('loja-catalog-search-panel');
  const filterButton = byId('loja-catalog-filter-btn');
  const filterPopover = byId('loja-catalog-filters');
  const filterMonth = byId('loja-filter-month');
  const filterSort = byId('loja-filter-sort');
  const shareButton = byId('loja-share-group-btn');
  const pdfStatus = byId('loja-catalog-pdf-status');

  months.forEach((name, index) => {
    const option = document.createElement('option');
    option.value = pad(index + 1);
    option.textContent = name[0].toLocaleUpperCase('pt-BR') + name.slice(1);
    filterMonth.append(option);
  });

  const catalogPanels = new Map([
    [searchPanel, searchButton], [filterPopover, filterButton]
  ]);

  function showCatalogPanel(panel) {
    for (const popover of catalogPanels.keys()) popover.hidden = popover !== panel;
    searchButton.setAttribute('aria-expanded', String(!searchPanel.hidden));
    filterButton.setAttribute('aria-expanded', String(!filterPopover.hidden));
  }

  searchButton.addEventListener('click', () => {
    showCatalogPanel(searchPanel.hidden ? searchPanel : null);
    if (!searchPanel.hidden) catalogSearch.focus();
  });
  filterButton.addEventListener('click', () => {
    showCatalogPanel(filterPopover.hidden ? filterPopover : null);
    if (!filterPopover.hidden) filterMonth.focus();
  });
  filterMonth.addEventListener('change', renderCatalog);
  filterSort.addEventListener('change', renderCatalog);
  catalogDialog.addEventListener('cancel', event => {
    const active = [...catalogPanels].find(([panel]) => !panel.hidden);
    if (!active) return;
    event.preventDefault();
    showCatalogPanel(null);
    active[1].focus();
  });

  let catalogPdfLibrary;

  async function loadCatalogPdfLibrary() {
    if (typeof window.jspdf?.jsPDF === 'function') return window.jspdf.jsPDF;
    catalogPdfLibrary ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
      script.async = true;
      script.onload = () => {
        const constructor = window.jspdf?.jsPDF;
        if (typeof constructor === 'function') resolve(constructor);
        else reject(new Error('A biblioteca de PDF não foi inicializada.'));
      };
      script.onerror = () => {
        script.remove();
        reject(new Error('Conecte-se à internet para carregar o gerador de PDF.'));
      };
      document.head.append(script);
    }).catch(error => {
      catalogPdfLibrary = undefined;
      throw error;
    });
    return catalogPdfLibrary;
  }

  async function catalogPdfLogo() {
    try {
      const logo = new Image();
      logo.src = reactorButton.querySelector('img')?.src || 'emblema.webp';
      await logo.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 240;
      const ctx = canvas.getContext('2d');
      const scale = 240 / Math.max(logo.naturalWidth, logo.naturalHeight);
      const width = logo.naturalWidth * scale, height = logo.naturalHeight * scale;
      ctx.drawImage(logo, (240 - width) / 2, (240 - height) / 2, width, height);
      return canvas.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  async function generateCatalogPdf(Pdf, products, subtitle, query, logo) {
    const doc = new Pdf({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    const title = 'LOJA DE SUPLEMENTOS — CATÁLOGO & VALIDADES';
    const burgundy = '#480000', margin = 12, bottom = 280;
    const pageWidth = doc.internal.pageSize.getWidth();
    const cardWidth = pageWidth - 2 * margin;
    const textX = margin + 31;
    const textWidth = margin + cardWidth - textX - 5;
    doc.setProperties({ title: 'Loja de Suplementos — Catálogo & Validades', subject: subtitle });

    function drawHeader(first) {
      const bandHeight = first ? 35 : 27;
      const logoSize = first ? 20 : 15;
      const titleX = logo ? margin + logoSize + 5 : margin;
      doc.setFillColor(burgundy);
      doc.rect(0, 0, pageWidth, bandHeight, 'F');
      if (logo) doc.addImage(logo, 'PNG', margin, (bandHeight - logoSize) / 2, logoSize, logoSize, 'loja-logo');
      doc.setTextColor('#FFFFFF').setFont('helvetica', 'bold').setFontSize(first ? 14 : 11);
      doc.text(title, titleX, first ? 13 : 10);
      doc.setFont('helvetica', 'normal').setFontSize(first ? 10 : 9);
      doc.text(subtitle, titleX, first ? 21 : 17);
      if (first && query) {
        doc.setFontSize(9);
        doc.text(doc.splitTextToSize('Busca: ' + query.slice(0, 75), pageWidth - titleX - margin)[0], titleX, 27);
      }
      return bandHeight + 7;
    }

    function drawProductImage(data, y) {
      const size = 22, x = margin + 4, top = y + 4;
      doc.setFillColor('#F2F2F2').setDrawColor('#E3E3E3').rect(x, top, size, size, 'FD');
      if (validPhoto(data)) {
        try {
          const { width, height } = doc.getImageProperties(data);
          const scale = size / Math.max(width, height);
          const w = width * scale, h = height * scale;
          doc.addImage(data, 'JPEG', x + (size - w) / 2, top + (size - h) / 2, w, h);
          return;
        } catch {
          // Uma foto antiga inválida não impede a exportação dos outros produtos.
        }
      }
      doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor('#545454');
      doc.text('Sem foto', x + size / 2, top + size / 2 + 1, { align: 'center' });
    }

    function drawProductWhatsAppLink(event, y, cardHeight) {
      const w = 41, h = 7;
      const x = margin + cardWidth - w - 4, top = y + cardHeight - h - 3;
      doc.setFillColor(burgundy).roundedRect(x, top, w, h, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor('#FFFFFF');
      doc.text('Enviar no WhatsApp', x + w / 2, top + 4.8, { align: 'center' });
      doc.link(x, top, w, h, {
        url: 'https://api.whatsapp.com/send?text=' + encodeURIComponent(productWhatsAppText(event))
      });
    }

    let pageStart = drawHeader(true);
    let y = pageStart;
    for (const event of products) {
      const photo = await JarvisLojaPhotoDB.getPhoto(event.id) || event.imageData;
      const notes = [...new Set([cleanNote(event.note), cleanNote(event.promoNote)].filter(Boolean))];
      if (event.monthlyValidity && !notes.length) notes.push('Validade mensal');
      const lines = [];
      function appendLines(text, font, size, color, height) {
        doc.setFont('helvetica', font).setFontSize(size);
        for (const line of doc.splitTextToSize(text, textWidth)) {
          lines.push({ line, font, size, color, height });
        }
      }
      appendLines('Validade: ' + shortDate(event.date) + '/' + event.date.slice(0, 4), 'bold', 10, burgundy, 5.5);
      appendLines(cleanProduct(event.product), 'bold', 12, '#171717', 5.5);
      if (notes.length) appendLines('Observação: ' + notes.join(' · '), 'normal', 9, '#424242', 4.5);
      if (event.status === 'promotion') appendLines('Em Promoção na Loja', 'bold', 9, burgundy, 4.5);

      let firstPart = true;
      const cardHeight = Math.max(30, 18 + lines.reduce((sum, line) => sum + line.height, 0));
      if (y !== pageStart && y + cardHeight > bottom && (cardHeight <= bottom - 34 || bottom - y < 55)) {
        doc.addPage();
        y = pageStart = drawHeader(false);
      }
      while (lines.length) {
        const maxHeight = bottom - y;
        let used = 18, count = 0;
        while (count < lines.length && used + lines[count].height <= maxHeight) {
          used += lines[count++].height;
        }
        // Itens com observações excepcionalmente longas continuam na página seguinte.
        const height = Math.max(firstPart ? 30 : 12, used);
        doc.setFillColor('#FFFFFF').setDrawColor('#DFD7D7').setLineWidth(0.23);
        doc.roundedRect(margin, y, cardWidth, height, 2, 2, 'FD');
        if (firstPart) drawProductImage(photo, y);
        let lineY = y + 4;
        for (const { line, font, size, color, height: lineHeight } of lines.splice(0, count)) {
          doc.setFont('helvetica', font).setFontSize(size).setTextColor(color);
          doc.text(line, textX, lineY, { baseline: 'top' });
          lineY += lineHeight;
        }
        if (!lines.length) drawProductWhatsAppLink(event, y, height);
        firstPart = false;
        y += height + 3;
        if (lines.length) {
          doc.addPage();
          y = pageStart = drawHeader(false);
        }
      }
    }

    const total = doc.getNumberOfPages();
    for (let page = 1; page <= total; page++) {
      doc.setPage(page);
      doc.setDrawColor('#E3DADD').setLineWidth(0.23).line(margin, 285, pageWidth - margin, 285);
      doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor('#545454');
      doc.text('Página ' + page + ' de ' + total, pageWidth - margin, 291, { align: 'right' });
    }
    return doc;
  }

  shareButton.addEventListener('click', async () => {
    if (shareButton.disabled) return;
    const search = catalogSearch.value.trim();
    const products = filteredProducts(searchKey(search));
    if (!products.length) {
      pdfStatus.textContent = 'Nenhum produto corresponde aos filtros.';
      return;
    }
    const selected = filterMonth.selectedOptions[0];
    const monthName = filterMonth.value ? selected.textContent.trim() : '';
    const year = month.getFullYear();
    const scope = monthName ? monthName + ' / ' + year : 'Todos os meses';
    const subtitle = scope + ' · ' + products.length + (products.length === 1 ? ' produto' : ' produtos');
    const filename = 'Loja-Suplementos-' + (monthName
      ? monthName.normalize('NFD').replace(/\p{M}/gu, '') + '-' + year : 'Catalogo') + '.pdf';
    shareButton.disabled = true;
    pdfStatus.textContent = 'Gerando PDF...';
    try {
      const [Pdf, logo] = await Promise.all([loadCatalogPdfLibrary(), catalogPdfLogo()]);
      const doc = await generateCatalogPdf(Pdf, products, subtitle, search, logo);
      await doc.save(filename, { returnPromise: true });
      pdfStatus.textContent = 'PDF gerado.';
    } catch (error) {
      pdfStatus.textContent = 'Não foi possível gerar o PDF: ' + error.message;
    } finally {
      shareButton.disabled = false;
    }
  });

  const groupNotice = byId('loja-group-notice');
  const groupStatus = byId('loja-group-status');
  const groupCopyText = byId('loja-group-copy-text');
  const groupManualText = byId('loja-group-manual-text');
  let groupText = '';
  let groupCopyBusy = false;

  const shareTemplateDefaults = Object.freeze({
    mode: 'full_date_short_year', header: '', stripQty: true, footer: '', stampOnImage: true
  });

  function normalizeShareTemplate(value) {
    return {
      mode: ['full_date_short_year', 'short_date', 'date_and_name', 'custom'].includes(value?.mode) ? value.mode : shareTemplateDefaults.mode,
      header: typeof value?.header === 'string' ? value.header.trim() : '',
      stripQty: typeof value?.stripQty === 'boolean' ? value.stripQty : shareTemplateDefaults.stripQty,
      footer: typeof value?.footer === 'string' ? value.footer.trim() : '',
      stampOnImage: shareTemplateDefaults.stampOnImage
    };
  }

  function readShareTemplate() {
    try {
      return normalizeShareTemplate(JSON.parse(localStorage.getItem(SHARE_TEMPLATE_KEY)));
    } catch {
      return { ...shareTemplateDefaults };
    }
  }

  function shareProductName(item, template) {
    const name = cleanProduct(item.product).replace(/\s+/gu, ' ').trim();
    return template.stripQty ? name.replace(/^\d+\s*unid(?:ade)?s?\.?(?:\s*[-–—:]\s*|\s+)/iu, '') || name : name;
  }

  function shareStampDate(item) {
    return shortDate(item.date) + '/' + item.date.slice(2, 4);
  }

  function sharePhotoLabel(item, template) {
    return shortDate(item.date) + ' — ' + shareProductName(item, template);
  }

  function formatShareCaption(products, template) {
    if (template.mode === 'short_date') {
      return products.map(item => shortDate(item.date)).join('\n');
    }
    if (template.mode !== 'custom') {
      return products.map(item => {
        const date = shareStampDate(item);
        return template.mode === 'date_and_name' ? date + ' — ' + shareProductName(item, template) : date;
      }).join('\n');
    }
    const list = products.map(item => '• ' + sharePhotoLabel(item, template)).join('\n');
    return [template.header, list, template.footer].filter(Boolean).join('\n\n');
  }

  const templateDialog = byId('loja-share-template-dialog');
  const templateForm = byId('loja-share-template-form');
  const templateMode = byId('loja-share-template-mode');
  const templateHeader = byId('loja-share-template-header');
  const templateFooter = byId('loja-share-template-footer');
  const templateStrip = byId('loja-share-template-strip');
  const templatePreview = byId('loja-share-template-preview');
  const templateStampPreview = byId('loja-share-template-stamp-preview');
  const templateStatus = byId('loja-share-template-status');

  function draftShareTemplate() {
    return normalizeShareTemplate({
      mode: templateMode.value, header: templateHeader.value, footer: templateFooter.value,
      stripQty: templateStrip.checked
    });
  }

  function renderShareTemplatePreview() {
    const template = draftShareTemplate();
    const selected = filteredProducts('', true).filter(item => catalogSelection.has(item.id));
    const products = selected.length ? selected : [
      filteredProducts(searchKey(catalogSearch.value))[0] || { product: '01 Unid - Best Whey Toddy', date: '2027-02-11' }
    ];
    templatePreview.textContent = formatShareCaption(products, template);
    templateStampPreview.hidden = true;
    templateHeader.disabled = templateFooter.disabled = template.mode !== 'custom';
  }

  byId('loja-share-template-open').addEventListener('click', () => {
    const template = readShareTemplate();
    templateMode.value = template.mode;
    templateHeader.value = template.header;
    templateFooter.value = template.footer;
    templateStrip.checked = template.stripQty;
    templateStatus.hidden = true;
    renderShareTemplatePreview();
    templateDialog.showModal();
  });
  byId('loja-share-template-close').addEventListener('click', () => templateDialog.close());
  templateForm.addEventListener('input', renderShareTemplatePreview);
  templateForm.addEventListener('change', renderShareTemplatePreview);
  templateForm.addEventListener('submit', event => {
    event.preventDefault();
    try {
      localStorage.setItem(SHARE_TEMPLATE_KEY, JSON.stringify(draftShareTemplate()));
      templateDialog.close();
    } catch {
      templateStatus.textContent = 'Não foi possível salvar o modelo neste navegador.';
      templateStatus.hidden = false;
    }
  });

  function productWhatsAppText(item) {
    const oneLine = value => value.replace(/\s+/gu, ' ').trim();
    const name = oneLine(cleanProduct(item.product));
    const notes = [...new Set([cleanNote(item.note), cleanNote(item.promoNote)]
      .map(oneLine).filter(Boolean))].join(' · ');
    return '🔥 *' + name + '*\n📅 Validade: ' + shortDate(item.date) + '/' + item.date.slice(0, 4) +
      (notes ? '\nℹ️ ' + notes : '');
  }

  function canvasToPhotoBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob && blob.type === type ? resolve(blob) : reject(new Error('Conversão da imagem indisponível')),
        type, quality);
    });
  }

  function canvasToPhotoPng(canvas) {
    return canvasToPhotoBlob(canvas, 'image/png');
  }

  async function sharePhotoCanvas(photo, label = '') {
    if (!validPhoto(photo)) throw new Error('Foto não disponível');
    const image = new Image();
    image.src = photo;
    await image.decode();
    return drawSharePhoto(image, label);
  }

  function drawSharePhoto(image) {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth || image.width;
    canvas.height = image.naturalHeight || image.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponível para preparar a foto');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  async function buildStampedImageFile(dataUrl, dateLabel, fileName, decodedImage) {
    const imageType = 'image/jpeg';
    const label = String(dateLabel || '').trim() || 'Sem data';
    let bytes;
    if (decodedImage) {
      // Uma imagem já decodificada permite codificar ainda durante o clique.
      const jpeg = drawSharePhoto(decodedImage, label).toDataURL(imageType, 0.92);
      if (!validPhoto(jpeg)) throw new Error('Conversão da foto indisponível');
      bytes = Uint8Array.from(atob(jpeg.split(',')[1]), character => character.charCodeAt(0));
    } else {
      const canvas = await sharePhotoCanvas(dataUrl, label);
      bytes = await canvasToPhotoBlob(canvas, imageType, 0.92);
    }
    return new File([bytes], fileName || 'produto.jpg', { type: imageType });
  }

  async function groupPhotoDataPng(photo, label) {
    return canvasToPhotoPng(await sharePhotoCanvas(photo, label));
  }

  async function groupPhotoPng(event) {
    const photo = await JarvisLojaPhotoDB.getPhoto(event.id) || event.imageData;
    return groupPhotoDataPng(photo, shareStampDate(event));
  }

  async function copyGroupCaption() {
    groupManualText.hidden = true;
    try {
      await navigator.clipboard.writeText(groupText);
      groupStatus.textContent = '✅ Texto copiado! Cole a legenda no grupo do WhatsApp.';
    } catch {
      groupStatus.textContent = 'A cópia automática foi bloqueada. Selecione e copie o texto abaixo.';
      groupManualText.value = groupText;
      groupManualText.hidden = false;
      groupManualText.focus();
      groupManualText.select();
    }
  }

  async function copyProductForGroup(item) {
    if (groupCopyBusy) return;
    groupCopyBusy = true;
    try {
      const template = readShareTemplate();
      groupText = formatShareCaption([item], template);
      groupNotice.hidden = false;
      groupCopyText.hidden = groupManualText.hidden = true;
      groupStatus.textContent = 'Preparando para copiar…';

      if ((item.hasImage || validPhoto(item.imageData)) && typeof ClipboardItem === 'function' &&
          typeof navigator.clipboard?.write === 'function') {
        try {
          // A escrita começa no clique enquanto o PNG é preparado, preservando a ativação do navegador.
          const pngBlob = groupPhotoPng(item);
          pngBlob.catch(() => {});
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
          groupStatus.textContent = '✅ Foto copiada! Abra o grupo do WhatsApp e aperte Ctrl + V';
          return;
        } catch {
          // Se a cópia da foto não for permitida, tenta copiar a legenda.
        }
      }
      await copyGroupCaption();
    } finally {
      groupCopyBusy = false;
      groupCopyText.hidden = false;
    }
  }

  groupCopyText.addEventListener('click', copyGroupCaption);

  const batchDialog = byId('loja-batch-dialog');
  const batchFeedback = byId('loja-batch-feedback');
  const batchPhotos = byId('loja-batch-photos');
  const batchGridButton = byId('loja-batch-copy-grid');
  let batchContents;

  const batchProductDate = item => shortDate(item.date) + '/' + item.date.slice(0, 4);

  function sharedPhotoFilename(name, index) {
    const slug = searchKey(name).replace(/[^a-z0-9]+/g, '-').slice(0, 60);
    return (index + 1) + '-' + (slug || 'produto') + '.jpg';
  }

  async function buildShareEntry(item, index, template, data, decodedImage) {
    const name = shareProductName(item, template);
    const stamp = shareStampDate(item);
    const file = await buildStampedImageFile(data, stamp, sharedPhotoFilename(name, index), decodedImage);
    return { item, name, data, stamp, file };
  }

  async function readBatchPhoto(item, index, template) {
    let data;
    try {
      data = await JarvisLojaPhotoDB.getPhoto(item.id);
    } catch {
      // A cópia já carregada permite exportar se a consulta ao banco falhar.
    }
    if (!validPhoto(data)) data = item.imageData;
    const name = shareProductName(item, template);
    if (!validPhoto(data)) return { item, name, missing: Boolean(item.hasImage) };
    const stamp = shareStampDate(item);
    try {
      return await buildShareEntry(item, index, template, data);
    } catch {
      return { item, name, data, stamp, missing: true };
    }
  }

  function canShareBatch(files) {
    try {
      return files.length > 0 && typeof navigator.share === 'function' &&
        (typeof navigator.canShare !== 'function' || navigator.canShare({ files }));
    } catch {
      return false;
    }
  }

  async function tryWriteBatchText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  async function copyBatchImage(makePng, message) {
    try {
      if (typeof ClipboardItem !== 'function' || !navigator.clipboard?.write) {
        throw new Error('cópia indisponível');
      }
      const blob = makePng();
      blob.catch(() => {});
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      batchFeedback.textContent = message;
    } catch {
      batchFeedback.textContent = 'O navegador bloqueou a cópia da imagem. A lista em texto continua disponível.';
    }
  }

  function batchPhotoRow(entry) {
    const row = document.createElement('li'), title = document.createElement('strong');
    title.textContent = entry.name;
    if (entry.data) {
      const thumb = document.createElement('button'), button = document.createElement('button');
      thumb.type = button.type = 'button';
      thumb.className = 'loja-product-thumbnail';
      thumb.setAttribute('aria-label', 'Copiar foto de ' + title.textContent);
      button.textContent = '📋 Copiar Foto';
      const img = document.createElement('img');
      img.src = entry.data;
      img.alt = '';
      img.loading = 'lazy';
      thumb.append(img);
      const copy = () => copyBatchImage(() => groupPhotoDataPng(entry.data, entry.stamp), '✅ Foto copiada! Cole no grupo com Ctrl + V.');
      thumb.addEventListener('click', copy);
      button.addEventListener('click', copy);
      row.append(thumb, title, button);
    } else {
      const label = document.createElement('small');
      label.textContent = entry.missing ? 'Foto indisponível' : 'Sem foto';
      row.append(title, label);
    }
    return row;
  }

  async function batchGridPng(entries) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const columns = Math.min(entries.length, 4, Math.ceil(Math.sqrt(entries.length)));
    const gap = 16, cardWidth = 400, photoHeight = 260, titleHeight = 72;
    const rows = [];
    ctx.font = 'bold 22px sans-serif';
    for (let i = 0; i < entries.length; i += columns) {
      const cards = entries.slice(i, i + columns).map(entry => {
        const lines = [];
        let line = '';
        for (const word of entry.name.split(' ')) {
          if (line && ctx.measureText(line + ' ' + word).width > cardWidth - 32) {
            lines.push(line);
            line = word;
          } else line += (line ? ' ' : '') + word;
        }
        if (line) lines.push(line);
        return { entry, lines };
      });
      const height = photoHeight + 62 + 27 * Math.max(...cards.map(card => card.lines.length));
      rows.push({ cards, height });
    }
    const width = columns * cardWidth + (columns + 1) * gap;
    const height = titleHeight + gap + rows.reduce((sum, row) => sum + row.height + gap, 0);
    // Respect the canvas memory/dimension limits on mobile for large selections.
    const scale = Math.min(1, 8192 / Math.max(width, height), Math.sqrt(12000000 / (width * height)));
    canvas.width = Math.max(1, Math.ceil(width * scale));
    canvas.height = Math.max(1, Math.ceil(height * scale));
    ctx.scale(scale, scale);
    ctx.fillStyle = '#F5F2F2';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#480000';
    ctx.fillRect(0, 0, width, titleHeight);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 27px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('DESTAQUES DA LOJA', gap, titleHeight / 2, width - 2 * gap);
    let y = titleHeight + gap;
    for (const row of rows) {
      for (const [index, card] of row.cards.entries()) {
        const x = gap + index * (cardWidth + gap), photoWidth = cardWidth - 32;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(x, y, cardWidth, row.height);
        ctx.fillStyle = '#F1EEEE';
        ctx.fillRect(x + 16, y + 16, photoWidth, photoHeight);
        let image;
        if (card.entry.data) {
          try {
            image = await sharePhotoCanvas(card.entry.data, card.entry.stamp);
          } catch {
            image = null;
          }
        }
        if (image) {
          const fit = Math.min(photoWidth / image.width, photoHeight / image.height);
          const w = image.width * fit, h = image.height * fit;
          ctx.drawImage(image, x + (cardWidth - w) / 2, y + 16 + (photoHeight - h) / 2, w, h);
        } else {
          ctx.fillStyle = '#555555';
          ctx.font = '18px sans-serif';
          ctx.fillText('Sem foto', x + 29, y + 16 + photoHeight / 2);
        }
        ctx.fillStyle = '#171717';
        ctx.font = 'bold 22px sans-serif';
        card.lines.forEach((line, i) => ctx.fillText(line, x + 16, y + photoHeight + 35 + i * 27, photoWidth));
        ctx.fillStyle = '#480000';
        ctx.font = 'bold 18px sans-serif';
        ctx.fillText('Validade: ' + batchProductDate(card.entry.item), x + 16, y + row.height - 18, photoWidth);
      }
      y += row.height + gap;
    }
    return canvasToPhotoPng(canvas);
  }

  byId('loja-batch-close').addEventListener('click', () => batchDialog.close());
  batchGridButton.addEventListener('click', async () => {
    batchGridButton.disabled = true;
    try {
      await copyBatchImage(() => batchGridPng(batchContents.entries), '✅ Grade copiada! Cole no grupo com Ctrl + V.');
    } finally {
      batchGridButton.disabled = false;
    }
  });
  batchSend.addEventListener('click', async () => {
    if (busyBatch) return;
    events = loadCalendar();
    const products = filteredProducts('', true).filter(item => catalogSelection.has(item.id));
    if (!products.length) { renderCatalog(); return; }
    busyBatch = true;
    catalogBatchStatus.textContent = 'Preparando envio…';
    updateCatalogSelection();
    try {
      if (products.length === 1) await sendCatalogProduct(products[0]);
      else await openShareQueue(products, readShareTemplate());
    } catch (error) {
      catalogBatchStatus.textContent = 'Não foi possível preparar o envio: ' + error.message;
    } finally {
      busyBatch = false;
      if (catalogBatchStatus.textContent === 'Preparando envio…') catalogBatchStatus.textContent = '';
      updateCatalogSelection();
    }
  });

  const queueDialog = byId('loja-batch-queue-modal');
  const queueProgress = byId('loja-queue-progress');
  const queuePhoto = byId('loja-queue-photo');
  const queueName = byId('loja-queue-name');
  const queueCaption = byId('loja-queue-caption');
  const queueStatus = byId('loja-queue-status');
  const queueManual = byId('loja-queue-manual');
  const queueSend = byId('loja-queue-send');
  const queueSkip = byId('loja-queue-skip');
  const queueCopyCaption = byId('loja-queue-copy-caption');
  const queueSendAll = byId('loja-queue-send-all');
  let currentShareQueue;

  function queueStillOpen(queue) {
    return currentShareQueue === queue && queueDialog.open;
  }

  function renderShareQueue() {
    const queue = currentShareQueue;
    const item = queue.products[queue.index];
    const entry = queue.entries?.[queue.index];
    const position = queue.index + 1;
    queueProgress.textContent = 'Item ' + position + ' de ' + queue.products.length;
    queueName.textContent = shareProductName(item, queue.template);
    queueCaption.textContent = formatShareCaption([item], queue.template);
    const photo = entry?.data || item.imageData;
    queuePhoto.hidden = !validPhoto(photo);
    if (!queuePhoto.hidden) queuePhoto.src = photo;
    else queuePhoto.removeAttribute('src');
    queueManual.hidden = true;
    queueSend.textContent = '📲 Enviar Foto ' + position + '/' + queue.products.length + ' com Legenda';
    queueSendAll.hidden = queue.products.length === 1;
    queueSend.disabled = queueSkip.disabled = queueSendAll.disabled = queue.busy || !queue.entries;
    queueCopyCaption.disabled = queue.busy;
    queueStatus.textContent = queue.entries
      ? (entry.file ? '' : 'Este item está sem foto disponível. Você pode compartilhar a legenda ou pular.')
      : 'Carregando fotos…';
  }

  async function openShareQueue(products, template, prepared) {
    const queue = { products, template, index: 0, busy: false, entries: prepared };
    currentShareQueue = queue;
    renderShareQueue();
    queueDialog.showModal();
    if (prepared) return;
    try {
      queue.entries = await Promise.all(products.map((item, index) => readBatchPhoto(item, index, template)));
      if (queueStillOpen(queue)) renderShareQueue();
    } catch (error) {
      if (queueStillOpen(queue)) queueStatus.textContent = 'Não foi possível carregar a fila: ' + error.message;
    }
  }

  function advanceShareQueue(queue) {
    if (!queueStillOpen(queue)) return;
    queue.index++;
    if (queue.index >= queue.products.length) {
      queueDialog.close();
      catalogBatchStatus.textContent = 'Fila concluída.';
    } else renderShareQueue();
  }

  async function copyQueueCaption(text) {
    const copied = await tryWriteBatchText(text);
    queueManual.value = text;
    queueManual.hidden = copied;
    if (!copied) { queueManual.focus(); queueManual.select(); }
    queueStatus.textContent = copied
      ? 'Legenda copiada. Cole no WhatsApp.'
      : 'A cópia automática foi bloqueada. Copie a legenda abaixo.';
  }

  // Envia a foto sem nada escrito nela; a data é copiada para colar no campo de legenda do WhatsApp.
  function shareWithCaption(entry, template) {
    navigator.clipboard?.writeText(formatShareCaption([entry.item], template)).catch(() => {});
    return navigator.share({ files: [entry.file] });
  }

  async function sendCatalogProduct(item) {
    if (typeof navigator.share !== 'function' || (!item.hasImage && !validPhoto(item.imageData))) {
      return copyProductForGroup(item);
    }
    const template = readShareTemplate();
    let entry;
    try {
      const row = Array.from(catalogList.children).find(child => child.dataset.eventId === item.id);
      const img = row?.querySelector('.loja-product-thumbnail img');
      // Usa a miniatura já decodificada para manter a ativação do clique no compartilhamento nativo.
      if (img?.complete && img.naturalWidth && validPhoto(item.imageData) && img.src === item.imageData) {
        entry = await buildShareEntry(item, 0, template, item.imageData, img);
      } else {
        entry = await readBatchPhoto(item, 0, template);
      }
    } catch {
      return copyProductForGroup(item);
    }
    if (!entry.file || !canShareBatch([entry.file])) return copyProductForGroup(item);
    try {
      await shareWithCaption(entry, template);
    } catch (error) {
      if (error.name === 'AbortError') return;
      // Uma nova interação pode reativar o compartilhamento após a leitura do IndexedDB.
      await openShareQueue([item], template, [entry]);
      queueStatus.textContent = 'Toque em Enviar Foto para tentar novamente.';
    }
  }

  byId('loja-queue-close').addEventListener('click', () => queueDialog.close());
  queueSkip.addEventListener('click', () => advanceShareQueue(currentShareQueue));
  queueCopyCaption.addEventListener('click', () => {
    const queue = currentShareQueue;
    return copyQueueCaption(formatShareCaption([queue.products[queue.index]], queue.template));
  });

  queueSend.addEventListener('click', async () => {
    const queue = currentShareQueue;
    if (!queue?.entries || queue.busy) return;
    const entry = queue.entries[queue.index];
    const text = formatShareCaption([entry.item], queue.template);
    queue.busy = true;
    renderShareQueue();
    try {
      if (entry.file ? canShareBatch([entry.file]) : typeof navigator.share === 'function') {
        try {
          await (entry.file ? shareWithCaption(entry, queue.template) : navigator.share({ text }));
          advanceShareQueue(queue);
          return;
        } catch (error) {
          if (error.name === 'AbortError') return;
        }
      }
      if (!queueStillOpen(queue)) return;
      if (entry.data && typeof ClipboardItem === 'function' && navigator.clipboard?.write) {
        try {
          const png = groupPhotoDataPng(entry.data, entry.stamp);
          png.catch(() => {});
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
          queueStatus.textContent = 'Foto copiada. Cole no WhatsApp, copie a legenda e avance com Pular.';
          return;
        } catch {
          // A legenda ainda pode ser selecionada e copiada pelo usuário.
        }
      }
      await copyQueueCaption(text);
    } finally {
      queue.busy = false;
      if (queueStillOpen(queue)) {
        queueSend.disabled = queueSkip.disabled = queueSendAll.disabled = queueCopyCaption.disabled = false;
      }
    }
  });

  queueSendAll.addEventListener('click', async () => {
    const queue = currentShareQueue;
    if (!queue?.entries || queue.busy) return;
    queue.busy = true;
    renderShareQueue();
    try {
      const entries = queue.entries.slice(queue.index).filter(entry => entry.file);
      if (!entries.length) {
        queueStatus.textContent = 'Nenhuma foto disponível nos itens restantes.';
        return;
      }
      const files = entries.map(entry => entry.file);
      const missingCount = queue.products.length - queue.index - files.length;
      if (canShareBatch(files)) {
        try {
          // As datas já estão nas imagens, sem uma lista de datas no texto do envio.
          await navigator.share({ files });
          if (queueStillOpen(queue)) {
            queueDialog.close();
            catalogBatchStatus.textContent = missingCount
              ? 'Fotos encaminhadas ao compartilhamento. ' + missingCount + ' item(ns) sem foto.'
              : 'Fotos encaminhadas ao compartilhamento.';
          }
          return;
        } catch (error) {
          if (error.name === 'AbortError') return;
        }
      }
      if (queueStillOpen(queue)) {
        queueDialog.close();
        showStampedBatchAssistant(entries, missingCount);
      }
    } catch (error) {
      if (queueStillOpen(queue)) queueStatus.textContent = 'Não foi possível preparar as fotos: ' + error.message;
    } finally {
      queue.busy = false;
      if (queueStillOpen(queue)) {
        queueSend.disabled = queueSkip.disabled = queueSendAll.disabled = queueCopyCaption.disabled = false;
      }
    }
  });

  function showStampedBatchAssistant(entries, missingCount) {
    batchContents = { entries };
    batchPhotos.replaceChildren(...entries.map(batchPhotoRow));
    batchFeedback.textContent = 'Copie a grade ou as fotos para colar no WhatsApp.' +
      (missingCount ? ' ' + missingCount + ' item(ns) sem foto disponível.' : '');
    batchDialog.showModal();
  }

  const photoFeedbacks = new Map();
  for (const productList of [catalogList, list, byId('loja-radar-list')]) {
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.className = 'loja-photo-feedback';
    productList.before(status);
    photoFeedbacks.set(productList, status);
  }

  function focusEventAction(productList, id, action) {
    const button = Array.from(productList.children).find(row => row.dataset.eventId === id)
      ?.querySelector('[data-event-action="' + action + '"]');
    button?.focus({ preventScroll: true });
    return Boolean(button);
  }

  const editDialog = byId('loja-edit-modal');
  const editForm = byId('loja-edit-form');
  const editProduct = byId('loja-edit-product');
  const editDate = byId('loja-edit-date');
  const editNote = byId('loja-edit-note');
  const editSave = byId('loja-edit-save');
  const editFeedback = byId('loja-edit-feedback');
  const editClose = byId('loja-edit-close');
  let editTarget;

  function openProductEditor(item, productList) {
    editTarget = { id: item.id, list: productList };
    editProduct.value = item.product;
    editDate.value = item.date;
    editNote.value = item.note || item.promoNote || '';
    editFeedback.textContent = '';
    editDialog.showModal();
  }

  editClose.addEventListener('click', () => editDialog.close());
  editDialog.addEventListener('cancel', event => {
    if (editSave.disabled) event.preventDefault();
  });
  editDialog.addEventListener('close', () => {
    if (editDialog.open || !editTarget) return;
    const { id, list: productList } = editTarget;
    editTarget = null;
    if (!focusEventAction(productList, id, 'edit')) {
      productList.closest('dialog')?.querySelector('h2')?.focus({ preventScroll: true });
    }
  });

  editForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!editTarget || editSave.disabled) return;
    const { id, list: productList } = editTarget;
    const product = editProduct.value.trim(), date = editDate.value, note = editNote.value.trim();
    const [year, monthNumber, day] = date.split('-').map(Number);
    if (!product || normalizeDate(year, monthNumber, day) !== date) {
      editFeedback.textContent = 'Preencha o produto e uma data válida.';
      return;
    }
    editSave.disabled = editClose.disabled = true;
    try {
      await queueCalendar(async () => {
        const current = loadCalendar();
        const item = current.find(entry => entry.id === id);
        if (!item) {
          editFeedback.textContent = 'Este produto já foi excluído ou substituído.';
          return;
        }
        const newKey = eventKey({ product, date });
        if (current.some(entry => entry.id !== id &&
            (eventKey(entry) === newKey || entry.editedFrom === newKey))) {
          editFeedback.textContent = 'Esse produto já está cadastrado para ' + shortDate(date) + '.';
          return;
        }
        if (item.source === 'notepad') item.editedFrom ??= eventKey(item);
        if (date !== item.date) item.monthlyValidity = false;
        Object.assign(item, { product, date, note, promoNote: note });
        await saveEvents(current);
        const message = 'Alterações salvas para ' + product + '.';
        feedback.textContent = message;
        photoFeedbacks.get(productList).textContent = message;
        editDialog.close();
      });
    } catch (error) {
      editFeedback.textContent = 'Não foi possível salvar as alterações: ' + error.message;
    } finally {
      editSave.disabled = editClose.disabled = false;
    }
  });

  async function readProductImage(file) {
    if (typeof createImageBitmap === 'function') {
      try {
        return await createImageBitmap(file);
      } catch {
        // O decodificador de <img> pode aceitar imagens rejeitadas pelo bitmap.
      }
    }
    const src = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.onabort = () => reject(new Error('Leitura da foto cancelada.'));
      reader.readAsDataURL(file);
    });
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Imagem não reconhecida.'));
      img.src = src;
    });
  }

  async function compressProductPhoto(file) {
    const image = await readProductImage(file);
    try {
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      if (!width || !height) throw new Error('Imagem inválida');
      const maxSide = 1200;
      const scale = Math.min(1, maxSide / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Não foi possível processar a imagem.');
      ctx.fillStyle = '#050505';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', 0.85);
      if (!validPhoto(data)) throw new Error('JPEG inválido');
      return data;
    } finally {
      image.close?.();
    }
  }

  const addPhotoInput = byId('loja-add-photo-input');
  const addPhotoButton = byId('loja-add-photo-btn');
  const addPhotoRemove = byId('loja-add-photo-remove');
  const addPhotoPreview = byId('loja-add-photo-preview');
  const addPhotoStatus = byId('loja-add-photo-status');
  const addSave = form.querySelector('button[type="submit"]');
  let addPhotoData;
  let addPhotoRevision = 0;
  let addingProduct = false;

  function clearAddPhoto() {
    addPhotoRevision++;
    addPhotoData = undefined;
    addPhotoInput.value = '';
    addPhotoPreview.removeAttribute('src');
    addPhotoPreview.hidden = addPhotoRemove.hidden = true;
    addPhotoStatus.textContent = '';
    addSave.disabled = addingProduct;
  }

  addPhotoButton.addEventListener('click', () => addPhotoInput.click());
  addPhotoRemove.addEventListener('click', clearAddPhoto);
  form.addEventListener('reset', clearAddPhoto);
  addDialog.addEventListener('close', () => {
    if (!addDialog.open) clearAddPhoto();
  });
  addPhotoInput.addEventListener('change', async () => {
    const file = addPhotoInput.files[0];
    addPhotoInput.value = '';
    if (!file || addingProduct) return;
    const revision = ++addPhotoRevision;
    addSave.disabled = true;
    addPhotoStatus.textContent = 'Preparando foto…';
    try {
      const imageData = await compressProductPhoto(file);
      if (revision !== addPhotoRevision) return;
      addPhotoData = imageData;
      addPhotoPreview.src = imageData;
      addPhotoPreview.hidden = addPhotoRemove.hidden = false;
      addPhotoStatus.textContent = '';
    } catch {
      if (revision === addPhotoRevision) {
        addPhotoStatus.textContent = 'Não foi possível ler a foto. Tente JPEG, PNG ou WebP.';
      }
    } finally {
      if (revision === addPhotoRevision) addSave.disabled = addingProduct;
    }
  });

  photoInput.addEventListener('change', async () => {
    const file = photoInput.files[0], target = photoTarget;
    photoInput.value = '';
    photoTarget = null;
    if (!file || !target) return;
    const status = photoFeedbacks.get(target.list);
    status.textContent = 'Preparando foto…';
    let imageData;
    try {
      imageData = await compressProductPhoto(file);
    } catch {
      status.textContent = 'Não foi possível ler a foto. Verifique se o arquivo abre no seu PC ou tente JPEG, PNG ou WebP.';
      return;
    }
    try {
      await queueCalendar(async () => {
        const current = loadCalendar();
        const item = current.find(event => event.id === target.id);
        if (!item) {
          status.textContent = 'O produto mudou ou foi excluído. Abra a lista para selecionar a foto novamente.';
          return;
        }
        item.imageData = imageData;
        await commitCalendar(current);
        events = current;
        // Atualiza as listas sem reconstruir os calendários e perder o gatilho de abertura.
        radar(new Date());
        renderProducts();
        if (catalogDialog.open) renderCatalog();
        if (target.list.closest('dialog')?.open) {
          focusEventAction(target.list, item.id, 'photo');
        }
        status.textContent = 'Foto salva para ' + cleanProduct(item.product) + '.';
      });
    } catch (error) {
      status.textContent = error.name === 'QuotaExceededError'
        ? 'Armazenamento do navegador cheio. A foto anterior foi mantida.'
        : 'Não foi possível salvar a foto no armazenamento da Loja: ' + error.message;
    }
  });

  byId('loja-open-notes').addEventListener('click', () => byId('loja-notes-dialog').showModal());

  backupButton.addEventListener('click', async () => {
    backupButton.disabled = true;
    try {
      await queueCalendar(async () => {
        const photoBackup = await JarvisLojaPhotoDB.getAllPhotos();
        const backup = {
          format: 'jarvis-loja',
          version: 1,
          [CALENDAR_KEY]: loadList(CALENDAR_KEY).map(({ imageData, hasImage, ...event }) => {
            const photo = photoBackup.get(event.id) || imageData;
            if (hasImage && !validPhoto(photo)) throw new Error('Foto indisponível para ' + event.product + '.');
            return validPhoto(photo) ? { ...event, imageData: photo } : event;
          }),
          [NOTEPAD_KEY]: localStorage.getItem(NOTEPAD_KEY) || '',
          [FILES_KEY]: loadList(FILES_KEY),
          [EXCLUDED_KEY]: loadList(EXCLUDED_KEY),
          [SHARE_TEMPLATE_KEY]: readShareTemplate()
        };
        const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'jarvis-loja-backup.json';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        const products = backup[CALENDAR_KEY];
        const photoCount = products.filter(item => validPhoto(item.imageData)).length;
        feedback.textContent = 'Backup baixado: ' + products.length + ' produto(s) e ' + photoCount + ' foto(s).';
      });
    } catch (error) {
      feedback.textContent = 'Falha ao gerar backup: ' + error.message;
    } finally {
      backupButton.disabled = false;
    }
  });

  function parseBackup(raw) {
    const backup = JSON.parse(raw);
    if (!backup || Array.isArray(backup) || typeof backup !== 'object' ||
        (Object.hasOwn(backup, 'version') && backup.version !== 1) ||
        (Object.hasOwn(backup, 'format') && backup.format !== 'jarvis-loja')) {
      throw new Error('Formato de backup incompatível.');
    }
    const readList = (key, fallback) => {
      const value = backup[key] ?? fallback;
      return typeof value === 'string' ? JSON.parse(value) : value;
    };
    const importedEvents = readList(CALENDAR_KEY);
    const importedFiles = readList(FILES_KEY);
    const exclusions = readList(EXCLUDED_KEY, []);
    const notes = backup[NOTEPAD_KEY];
    const seenIds = new Set();
    const validDate = date => {
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
      return normalizeDate(...date.split('-').map(Number)) === date;
    };
    const validEvent = item => {
      if (!item || typeof item.id !== 'string' || !item.id || seenIds.has(item.id) ||
          typeof item.product !== 'string' || !item.product.trim() || !validDate(item.date) ||
          !['scheduled', 'promotion'].includes(item.status) ||
          !['manual', 'notepad'].includes(item.source) ||
          (item.imageData !== undefined && !validPhoto(item.imageData)) ||
          ['note', 'promoNote', 'sourceFile', 'editedFrom'].some(key => item[key] !== undefined && typeof item[key] !== 'string') ||
          (item.monthlyValidity !== undefined && typeof item.monthlyValidity !== 'boolean') ||
          (item.sourceFiles !== undefined && (!Array.isArray(item.sourceFiles) ||
            !item.sourceFiles.every(source => typeof source === 'string')))) return false;
      seenIds.add(item.id);
      return true;
    };
    if (!Array.isArray(importedEvents) || !importedEvents.every(validEvent) || typeof notes !== 'string' ||
        !Array.isArray(importedFiles) || !importedFiles.every(file => file && typeof file.name === 'string' &&
          Number.isSafeInteger(file.count) && file.count >= 0) ||
        !Array.isArray(exclusions) || !exclusions.every(value => typeof value === 'string')) {
      throw new Error('O arquivo precisa conter calendário, notas e histórico de importações válidos.');
    }
    const template = Object.hasOwn(backup, SHARE_TEMPLATE_KEY)
      ? JSON.stringify(normalizeShareTemplate(backup[SHARE_TEMPLATE_KEY])) : null;
    return [importedEvents, notes, JSON.stringify(importedFiles), JSON.stringify(exclusions), template];
  }

  async function restoreBackup(serialized) {
    const incoming = pruneLegacyEvents(serialized[0]).map(({ hasImage, ...event }) => event);
    migrateSources(serialized[1], incoming);
    photos = await JarvisLojaPhotoDB.getAllPhotos();
    const previous = backupKeys.map(key => localStorage.getItem(key));
    await commitCalendar(incoming, metadata => {
      const values = [metadata, ...serialized.slice(1).map((value, index) => value ?? previous[index + 1])];
      try {
        backupKeys.forEach(key => localStorage.removeItem(key));
        backupKeys.forEach((key, index) => {
          if (values[index] !== null) localStorage.setItem(key, values[index]);
        });
      } catch (error) {
        backupKeys.forEach(key => localStorage.removeItem(key));
        backupKeys.forEach((key, index) => {
          if (previous[index] !== null) localStorage.setItem(key, previous[index]);
        });
        throw error;
      }
    }, true);

    events = incoming;
    noteField.value = serialized[1];
    month = initialMonth(events);
    selectedDate = null;
    byId('loja-event-date').value = dateKey(month);
    render();
    renderFiles();
    if (events.some(legacyImport)) {
      try {
        await parseLojaNotepad(noteField.value, { repairLegacy: true });
      } catch (error) {
        byId('loja-notepad-status').textContent = 'Backup restaurado. Há datas antigas para conferir: ' + error.message;
      }
    }
  }

  restoreButton.addEventListener('click', () => restoreInput.click());
  restoreInput.addEventListener('change', async () => {
    const file = restoreInput.files[0];
    restoreInput.value = '';
    if (!file) return;
    if (attachmentButton.disabled) {
      feedback.textContent = 'Aguarde o término da importação para restaurar o backup.';
      return;
    }
    restoreButton.disabled = true;
    try {
      const data = parseBackup(await file.text());
      await queueCalendar(() => restoreBackup(data));
      feedback.textContent = 'Backup restaurado. ' + events.length + ' produto(s) no calendário.';
    } catch (error) {
      feedback.textContent = error.name === 'QuotaExceededError' ? 'Espaço insuficiente. Os dados anteriores foram mantidos.'
        : error instanceof SyntaxError ? 'Arquivo JSON inválido.' : 'Falha ao restaurar: ' + error.message;
    } finally {
      restoreButton.disabled = false;
    }
  });

  const installButton = byId('loja-install');
  let installPrompt;
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    installButton.hidden = false;
  });
  installButton.addEventListener('click', async () => {
    const prompt = installPrompt;
    installPrompt = undefined;
    installButton.hidden = true;
    if (prompt) await prompt.prompt();
  });
  window.addEventListener('appinstalled', () => { installButton.hidden = true; });
  if ('serviceWorker' in navigator && window.isSecureContext && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      feedback.textContent = 'O navegador não conseguiu preparar o modo offline.';
    });
  }

  window.addEventListener('storage', event => {
    if (event.key === NOTEPAD_KEY) {
      noteField.value = event.newValue || '';
    }
    if (event.key === FILES_KEY || event.key === null) renderFiles();
    if (event.key === CALENDAR_KEY || event.key === null) {
      queueCalendar(async () => {
        photos = await JarvisLojaPhotoDB.getAllPhotos();
        events = pruneLegacyEvents(loadCalendar());
        render();
      }).catch(() => {
        events = pruneLegacyEvents(loadCalendar());
        render();
        feedback.textContent = 'Não foi possível atualizar as fotos de outra janela.';
      });
    }
  });
  window.addEventListener('focus', () => radar(new Date()));
  byId('loja-event-date').value = dateKey(new Date());
  renderFiles();
  render();
  queueCalendar(async () => {
    photos = await JarvisLojaPhotoDB.getAllPhotos();
    const stored = loadList(CALENDAR_KEY);
    const current = pruneLegacyEvents(loadCalendar());
    migrateSources(noteField.value, current);
    if (stored.length !== current.length || JSON.stringify(stored) !== calendarMetadata(current)) {
      await commitCalendar(current);
    }
    events = current;
    if (events.some(legacyImport)) await parseLojaNotepad(noteField.value, { repairLegacy: true });
    else render();
  }).catch(error => {
    events = pruneLegacyEvents(loadCalendar());
    render();
    feedback.textContent = 'Não foi possível preparar o armazenamento das fotos: ' + error.message;
  });
})();
