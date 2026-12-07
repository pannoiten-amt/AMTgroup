/* Wires Google sign-in, Picker, and Drive upload onto the existing page.
   The drop zone and local file input stay as the original page built them. */
(function () {
  var D = window.AMTDrive;
  var cfg = window.AMT_GDRIVE_CONFIG || {};
  var accessToken = '';
  var tokenClient = null;
  var tokenWait = null;
  var slotMsg = { tb: null, prior: null };
  var saveMsg = null;
  var SCOPES = cfg.SCOPES || 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file';

  function configured() { return D && D.isDriveConfigured(cfg); }

  function setStatus(el, text, kind) {
    if (!el) return;
    el.className = 'gd-status' + (kind ? ' ' + kind : '');
    el.textContent = '';
    if (text && text.href) {
      el.appendChild(document.createTextNode(text.text + ' '));
      var a = document.createElement('a');
      a.href = text.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = 'เปิดไฟล์ใน Drive';
      el.appendChild(a);
      return;
    }
    el.textContent = text || '';
  }

  function setSlot(slot, text, kind) {
    slotMsg[slot] = { text: text, kind: kind || '' };
    setStatus(document.querySelector('.gd-status[data-gd-slot="' + slot + '"]'), text, kind);
  }

  function setSave(text, kind) {
    saveMsg = { text: text, kind: kind || '' };
    setStatus(document.getElementById('gd-save-status'), text, kind);
  }

  function btn(label, action, slot) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'gd-btn' + (action === 'pick' ? ' block' : '');
    b.textContent = label;
    b.setAttribute('data-gd-action', action);
    if (slot) b.setAttribute('data-gd-slot', slot);
    return b;
  }

  function buildSlot(slot, title) {
    var box = document.createElement('div');
    box.className = 'gd-slot';
    box.setAttribute('data-gd-slot', slot);
    var label = document.createElement('div');
    label.className = 'gd-label';
    label.textContent = title;
    var pickRow = document.createElement('div');
    pickRow.className = 'gd-row';
    pickRow.appendChild(btn('เลือกจาก Google Drive', 'pick', slot));
    var linkRow = document.createElement('div');
    linkRow.className = 'gd-row';
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'gd-link';
    input.placeholder = 'วางลิงก์ไฟล์จาก Google Drive';
    input.setAttribute('aria-label', 'วางลิงก์ไฟล์จาก Google Drive');
    input.setAttribute('data-gd-slot', slot);
    input.autocomplete = 'off';
    input.spellcheck = false;
    linkRow.appendChild(input);
    linkRow.appendChild(btn('เปิดไฟล์', 'open-link', slot));
    var status = document.createElement('div');
    status.className = 'gd-status';
    status.setAttribute('data-gd-slot', slot);
    box.appendChild(label);
    box.appendChild(pickRow);
    box.appendChild(linkRow);
    box.appendChild(status);
    if (slotMsg[slot]) setStatus(status, slotMsg[slot].text, slotMsg[slot].kind);
    return box;
  }

  function handlers() {
    return {
      assignFile: window.assignFile,
      receiveFile: window.receiveFile,
      showError: window.showError
    };
  }

  function requireSetup(slot) {
    if (configured()) return false;
    var message = D.MESSAGES.notConfigured;
    if (slot) setSlot(slot, message, 'bad');
    else setSave(message, 'bad');
    var banner = document.querySelector('.gd-banner');
    if (banner) banner.scrollIntoView({ block: 'nearest' });
    return true;
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var found = document.querySelector('script[src="' + src + '"]');
      if (found && found.getAttribute('data-gd-loaded') === '1') { resolve(); return; }
      if (found) {
        found.addEventListener('load', function () { resolve(); }, { once: true });
        found.addEventListener('error', function () { reject(new Error('โหลดสคริปต์ Google ไม่สำเร็จ')); }, { once: true });
        return;
      }
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { s.setAttribute('data-gd-loaded', '1'); resolve(); };
      s.onerror = function () { reject(new Error('โหลดสคริปต์ Google ไม่สำเร็จ')); };
      document.head.appendChild(s);
    });
  }

  function ensureToken() {
    if (accessToken) return Promise.resolve(accessToken);
    return loadScript('https://accounts.google.com/gsi/client').then(function () {
      return new Promise(function (resolve, reject) {
        tokenWait = { resolve: resolve, reject: reject };
        if (!tokenClient) {
          tokenClient = google.accounts.oauth2.initTokenClient({
            client_id: cfg.CLIENT_ID,
            scope: SCOPES,
            callback: function (resp) {
              var wait = tokenWait;
              tokenWait = null;
              if (!wait) return;
              if (resp && resp.access_token) {
                accessToken = resp.access_token;
                var sign = document.querySelector('.gd-signin');
                if (sign) sign.textContent = 'เข้าสู่ระบบ Google แล้ว';
                wait.resolve(accessToken);
              } else {
                var err = new Error(D.MESSAGES.notSignedIn);
                err.code = 'notSignedIn';
                wait.reject(err);
              }
            }
          });
        }
        tokenClient.requestAccessToken({ prompt: '' });
      });
    });
  }

  function loadPicker() {
    return loadScript('https://apis.google.com/js/api.js').then(function () {
      return new Promise(function (resolve, reject) {
        if (!window.gapi) { reject(new Error('โหลด Google Picker ไม่สำเร็จ')); return; }
        gapi.load('picker', { callback: resolve, onerror: reject });
      });
    });
  }

  function pickerBuilder(token) {
    return new google.picker.PickerBuilder()
      .setAppId(String(cfg.APP_ID))
      .setOAuthToken(token)
      .setDeveloperKey(cfg.API_KEY)
      .setOrigin(window.location.origin)
      .enableFeature(google.picker.Feature.SUPPORT_DRIVES);
  }

  function enableDrives(view) {
    if (view && typeof view.setEnableDrives === 'function') view.setEnableDrives(true);
    return view;
  }

  function fileViews() {
    var mimes = [D.SHEET_MIME, D.XLSX_MIME, D.XLS_MIME, D.PDF_MIME].join(',');
    function view(owned) {
      var v = enableDrives(new google.picker.DocsView(google.picker.ViewId.DOCS))
        .setIncludeFolders(true)
        .setSelectFolderEnabled(false)
        .setMimeTypes(mimes);
      if (owned === false && typeof v.setOwnedByMe === 'function') v.setOwnedByMe(false);
      return v;
    }
    return [view(true), view(false)];
  }

  function openFilePicker(slot) {
    return ensureToken().then(loadPicker).then(function () {
      return new Promise(function (resolve) {
        var builder = pickerBuilder(accessToken).setTitle('เลือกไฟล์จาก Google Drive');
        fileViews().forEach(function (view) { builder.addView(view); });
        builder.setCallback(function (data) {
          if (!data || data.action !== google.picker.Action.PICKED || !data.docs || !data.docs[0]) {
            resolve(null);
            return;
          }
          resolve(data.docs[0]);
        }).build().setVisible(true);
      });
    }).then(function (doc) {
      if (!doc) return;
      setSlot(slot, 'กำลังดึงไฟล์จาก Drive…', '');
      return D.fetchDriveFile({ fileId: doc.id, accessToken: accessToken }).then(function (got) {
        D.handoffPickedFile(got.file, slot, handlers());
        setSlot(slot, 'โหลดแล้ว: ' + got.file.name, 'ok');
      });
    }).catch(function (err) {
      setSlot(slot, (err && err.message) || D.MESSAGES.noPermission, 'bad');
    });
  }

  function openLink(slot, raw) {
    if (requireSetup(slot)) return;
    var parsed = D.parseDriveLink(raw);
    if (!parsed.ok || parsed.kind === 'folder') {
      var code = parsed.kind === 'folder' ? 'folder' : (parsed.reason || 'garbage');
      setSlot(slot, D.MESSAGES[code] || D.MESSAGES.garbage, 'bad');
      return;
    }
    setSlot(slot, 'กำลังเปิดลิงก์…', '');
    ensureToken().then(function (token) {
      return D.fetchDriveFile({ fileId: parsed.id, accessToken: token });
    }).then(function (got) {
      D.handoffPickedFile(got.file, slot, handlers());
      setSlot(slot, 'โหลดแล้ว: ' + got.file.name, 'ok');
    }).catch(function (err) {
      var code = err && err.code;
      if (code === 'noPermission') {
        setSlot(slot, D.MESSAGES.noPermission + ' กำลังเปิดหน้าต่างให้เลือกไฟล์แทน', 'bad');
        openFilePicker(slot);
        return;
      }
      setSlot(slot, (err && err.message) || D.MESSAGES.garbage, 'bad');
    });
  }

  function outputName() {
    var company = window.V2 && V2.postCheck && V2.postCheck.company;
    var year = window.V2 && V2.postCheck && V2.postCheck.year;
    if (typeof window.afFileName === 'function') return window.afFileName(company, year, 'T2');
    return 'Draft_T2.xlsx';
  }

  function outputBytes() {
    if (!window.V2 || !V2.bufT2) return null;
    return V2.bufT2 instanceof Uint8Array ? V2.bufT2 : new Uint8Array(V2.bufT2);
  }

  function saveToFolder(folderId, fromPicker) {
    if (requireSetup()) return Promise.resolve();
    var bytes = outputBytes();
    if (!bytes) { setSave(D.MESSAGES.saveNoFile, 'bad'); return Promise.resolve(); }
    setSave('กำลังบันทึกลง Google Drive…', '');
    return ensureToken().then(function (token) {
      return D.uploadXlsx({
        folderId: folderId,
        filename: outputName(),
        bytes: bytes,
        accessToken: token
      });
    }).then(function (saved) {
      var href = D.safeDriveHref(saved.webViewLink);
      setSave(href ? { text: 'บันทึกแล้วชื่อ ' + saved.name, href: href } : ('บันทึกแล้วชื่อ ' + saved.name), 'ok');
    }).catch(function (err) {
      if (err && err.code === 'saveDenied' && !fromPicker) {
        setSave(D.MESSAGES.saveDenied, 'bad');
        return openFolderPicker(true);
      }
      setSave((err && err.message) || D.MESSAGES.uploadFailed, 'bad');
    });
  }

  function openFolderPicker(afterDenied) {
    if (requireSetup()) return Promise.resolve();
    return ensureToken().then(loadPicker).then(function () {
      return new Promise(function (resolve) {
        var folders = enableDrives(new google.picker.DocsView(google.picker.ViewId.FOLDERS))
          .setSelectFolderEnabled(true)
          .setIncludeFolders(true);
        if (cfg.DEFAULT_SAVE_FOLDER_ID && typeof folders.setParent === 'function') folders.setParent(cfg.DEFAULT_SAVE_FOLDER_ID);
        var shared = enableDrives(new google.picker.DocsView(google.picker.ViewId.FOLDERS))
          .setSelectFolderEnabled(true)
          .setIncludeFolders(true);
        if (typeof shared.setOwnedByMe === 'function') shared.setOwnedByMe(false);
        pickerBuilder(accessToken)
          .setTitle(afterDenied ? 'เลือกโฟลเดอร์งาน Grouping ลูกค้ารอย้าย' : 'เลือกโฟลเดอร์ที่จะบันทึก')
          .addView(folders)
          .addView(shared)
          .setCallback(function (data) {
            if (!data || data.action !== google.picker.Action.PICKED || !data.docs || !data.docs[0]) {
              resolve(null);
              return;
            }
            resolve(data.docs[0].id);
          })
          .build()
          .setVisible(true);
      });
    }).then(function (folderId) {
      if (!folderId) return;
      return saveToFolder(folderId, true);
    }).catch(function (err) {
      setSave((err && err.message) || D.MESSAGES.uploadFailed, 'bad');
    });
  }

  function enhance() {
    var main = document.getElementById('main');
    if (!main || !D) return;
    var body = main.querySelector('.v2-body');
    if (body && !configured() && !body.querySelector('.gd-banner')) {
      var banner = document.createElement('div');
      banner.className = 'gd-banner';
      banner.textContent = D.MESSAGES.notConfigured;
      body.insertBefore(banner, body.firstChild);
    }
    var files = main.querySelector('.v2-files');
    if (files && !files.querySelector('.gd-col')) {
      var cards = Array.prototype.filter.call(files.children, function (el) {
        return el.classList && el.classList.contains('v2-file');
      });
      var slots = [
        { id: 'tb', title: 'Trial Balance (TB) · วางลิงก์ไฟล์จาก Google Drive' },
        { id: 'prior', title: 'Prior Year T2 · วางลิงก์ไฟล์จาก Google Drive' }
      ];
      cards.forEach(function (card, index) {
        var meta = slots[index];
        if (!meta) return;
        var col = document.createElement('div');
        col.className = 'gd-col';
        card.replaceWith(col);
        col.appendChild(card);
        col.appendChild(buildSlot(meta.id, meta.title));
      });
    }
    var downloads = main.querySelectorAll('button.v2-dlbtn');
    Array.prototype.forEach.call(downloads, function (button) {
      if ((button.textContent || '').trim() !== 'ดาวน์โหลด') return;
      var host = button.closest('.v2-download') || button.parentNode;
      if (!host || host.parentNode.querySelector('[data-gd-action="save-default"]')) return;
      var row = document.createElement('div');
      row.className = 'gd-save';
      row.appendChild(btn('บันทึกลง Google Drive', 'save-default'));
      row.appendChild(btn('เลือกโฟลเดอร์อื่น', 'save-pick'));
      var status = document.createElement('div');
      status.className = 'gd-status';
      status.id = 'gd-save-status';
      host.insertAdjacentElement('afterend', row);
      row.insertAdjacentElement('afterend', status);
      if (saveMsg) setStatus(status, saveMsg.text, saveMsg.kind);
    });
    var bar = document.querySelector('.t2z .topbar');
    if (bar && !bar.querySelector('.gd-signin')) {
      var sign = document.createElement('button');
      sign.type = 'button';
      sign.className = 'gd-signin';
      sign.setAttribute('data-gd-action', 'signin');
      sign.textContent = accessToken ? 'เข้าสู่ระบบ Google แล้ว' : 'เข้าสู่ระบบ Google Drive';
      bar.appendChild(sign);
    }
  }

  document.addEventListener('click', function (event) {
    var el = event.target && event.target.closest ? event.target.closest('[data-gd-action]') : null;
    if (!el) return;
    event.preventDefault();
    event.stopPropagation();
    var action = el.getAttribute('data-gd-action');
    var slot = el.getAttribute('data-gd-slot');
    if (action === 'pick') {
      if (requireSetup(slot)) return;
      openFilePicker(slot);
      return;
    }
    if (action === 'open-link') {
      var input = document.querySelector('.gd-link[data-gd-slot="' + slot + '"]');
      openLink(slot, input ? input.value : '');
      return;
    }
    if (action === 'save-default') {
      saveToFolder(cfg.DEFAULT_SAVE_FOLDER_ID, false);
      return;
    }
    if (action === 'save-pick') {
      openFolderPicker(false);
      return;
    }
    if (action === 'signin') {
      if (requireSetup()) return;
      ensureToken().catch(function (err) { setSave((err && err.message) || D.MESSAGES.notSignedIn, 'bad'); });
    }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter' || !event.target || !event.target.matches || !event.target.matches('.gd-link')) return;
    event.preventDefault();
    openLink(event.target.getAttribute('data-gd-slot'), event.target.value);
  });

  document.addEventListener('paste', function (event) {
    var target = event.target;
    if (!target || !target.matches || !target.matches('.gd-link')) return;
    var slot = target.getAttribute('data-gd-slot');
    setTimeout(function () { openLink(slot, target.value); }, 0);
  });

  if (typeof window.renderV2 === 'function') {
    var previous = window.renderV2;
    window.renderV2 = function () {
      var result = previous.apply(this, arguments);
      try { enhance(); } catch (err) { console.error(err); }
      return result;
    };
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', enhance);
  } else {
    enhance();
  }
})();
