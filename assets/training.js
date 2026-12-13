/* Adyton Sacrarium — Your Friend James Reynolds Training
   Free forever. The only gate: a free account (name + email) before
   downloading the fillable PDFs. Login lives on the training side only.
   Backend: Supabase (assets/config.js -> window.TRAINING_CONFIG).
   Empty config or unreachable backend -> LOCAL MODE: account, progress
   and worksheets live in localStorage; the UX is identical. */
(function () {
  "use strict";

  var LS_ACCOUNT = "adyton.account.v1";
  var LS_PROGRESS = "adyton.progress.v1";
  var LS_WORKSHEETS = "adyton.worksheets.v1";
  var LS_DOWNLOADS = "adyton.downloads.v1";
  var LS_PENDING = "adyton.pendingDownload.v1";

  var scriptEl = document.currentScript;
  var ROOT = "";
  if (scriptEl && scriptEl.src) ROOT = scriptEl.src.replace(/assets\/training\.js.*$/, "");
  var pageSlug = (document.body && document.body.getAttribute("data-training")) || "";
  var courseSlug = (document.body && document.body.getAttribute("data-course-slug")) || pageSlug;

  var cfg = window.TRAINING_CONFIG || {};
  var supabaseConfigured = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  var sb = null;
  var mode = "local"; // "supabase" once a client + session check succeed
  var user = null; // {id, name, email, source_training}
  var listeners = [];
  var readyResolve;
  var ready = new Promise(function (r) { readyResolve = r; });

  /* ---------- storage helpers ---------- */
  function lsGet(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return fallback; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  function lsDel(key) { try { localStorage.removeItem(key); } catch (e) {} }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function emit() { listeners.forEach(function (fn) { try { fn(user, mode); } catch (e) {} }); renderAccountBars(); renderSummaries(); }

  /* ---------- toast ---------- */
  var toastEl = null, toastTimer = null;
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "t-toast"; toastEl.setAttribute("role", "status"); toastEl.setAttribute("aria-live", "polite");
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg; toastEl.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.classList.remove("show"); }, 4200);
  }

  /* ---------- account ---------- */
  function localAccount() { return lsGet(LS_ACCOUNT, null); }
  function setLocalAccount(name, email, source) {
    var acct = { id: "local", name: name, email: email, source_training: source || pageSlug || null, created_at: new Date().toISOString() };
    lsSet(LS_ACCOUNT, acct); user = acct; mode = "local"; emit(); return acct;
  }
  function userFromSupabase(u) {
    if (!u) return null;
    var md = u.user_metadata || {};
    return { id: u.id, name: md.name || md.full_name || "", email: u.email || "", source_training: md.source_training || null };
  }

  function initSupabase() {
    if (!supabaseConfigured || !window.supabase || !window.supabase.createClient) return Promise.resolve(false);
    try { sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey); }
    catch (e) { sb = null; return Promise.resolve(false); }
    return sb.auth.getSession().then(function (res) {
      mode = "supabase";
      var session = res && res.data && res.data.session;
      if (session && session.user) { user = userFromSupabase(session.user); afterLogin(); }
      // Backend configured: a stale local-mode account is NOT a real
      // account — never let it bypass lead capture. Progress/worksheets
      // in localStorage are kept and sync after real sign-in.
      sb.auth.onAuthStateChange(function (_evt, session2) {
        if (session2 && session2.user) { mode = "supabase"; user = userFromSupabase(session2.user); afterLogin(); emit(); maybePendingBanner(); }
      });
      return true;
    }).catch(function () { sb = null; mode = "local"; return false; });
  }

  var syncedFor = null;
  function afterLogin() {
    if (!sb || !user || user.id === "local" || syncedFor === user.id) return;
    syncedFor = user.id;
    // Profile is created by the DB trigger from auth metadata; best-effort fill.
    sb.from("profiles").update({ name: user.name || null, source_training: user.source_training || pageSlug || null })
      .eq("id", user.id).then(function () {}, function () {});
    syncFromSupabase();
  }

  /* ---------- progress + worksheets (local first, Supabase when live) ---------- */
  function allProgress() { return lsGet(LS_PROGRESS, {}); }
  function allWorksheets() { return lsGet(LS_WORKSHEETS, {}); }
  function isComplete(slug, lessonId) {
    var p = allProgress(); return !!(p[slug] && p[slug][lessonId] && p[slug][lessonId].completed);
  }
  function completedCount(slug) {
    var p = allProgress()[slug] || {}, n = 0;
    Object.keys(p).forEach(function (k) { if (p[k] && p[k].completed) n++; });
    return n;
  }
  function setComplete(slug, lessonId, done) {
    var p = allProgress(); p[slug] = p[slug] || {};
    p[slug][lessonId] = { completed: !!done, updated_at: new Date().toISOString() };
    lsSet(LS_PROGRESS, p); renderSummaries(); updateCourseProgress();
    if (sb && user && user.id !== "local") {
      var q = done
        ? sb.from("lesson_progress").upsert({ user_id: user.id, course_slug: slug, lesson_id: lessonId }, { onConflict: "user_id,course_slug,lesson_id" })
        : sb.from("lesson_progress").delete().eq("user_id", user.id).eq("course_slug", slug).eq("lesson_id", lessonId);
      q.then(function () {}, function () {});
    }
  }
  function getWorksheet(slug, lessonId) {
    var w = allWorksheets(); return (w[slug] && w[slug][lessonId]) || {};
  }
  var wsTimers = {};
  function saveWorksheet(slug, lessonId, fields) {
    var w = allWorksheets(); w[slug] = w[slug] || {}; w[slug][lessonId] = fields;
    lsSet(LS_WORKSHEETS, w);
    if (sb && user && user.id !== "local") {
      var key = slug + "/" + lessonId;
      clearTimeout(wsTimers[key]);
      wsTimers[key] = setTimeout(function () {
        sb.from("worksheet_submissions").upsert(
          { user_id: user.id, course_slug: slug, lesson_id: lessonId, fields: fields },
          { onConflict: "user_id,course_slug,lesson_id" }
        ).then(function () {}, function () {});
      }, 700);
    }
  }
  function syncFromSupabase() {
    if (!sb || !user || user.id === "local") return;
    sb.from("lesson_progress").select("course_slug,lesson_id,completed_at").eq("user_id", user.id)
      .then(function (res) {
        if (!res || res.error || !res.data) return;
        var p = allProgress();
        res.data.forEach(function (row) {
          p[row.course_slug] = p[row.course_slug] || {};
          p[row.course_slug][row.lesson_id] = { completed: true, updated_at: row.completed_at };
        });
        lsSet(LS_PROGRESS, p); hydrateCourse(); renderSummaries(); updateCourseProgress();
        // Push any local-only completions up.
        Object.keys(p).forEach(function (slug) {
          Object.keys(p[slug]).forEach(function (lid) {
            if (p[slug][lid] && p[slug][lid].completed) {
              sb.from("lesson_progress").upsert({ user_id: user.id, course_slug: slug, lesson_id: lid },
                { onConflict: "user_id,course_slug,lesson_id" }).then(function () {}, function () {});
            }
          });
        });
      }, function () {});
    sb.from("worksheet_submissions").select("course_slug,lesson_id,fields").eq("user_id", user.id)
      .then(function (res) {
        if (!res || res.error || !res.data) return;
        var w = allWorksheets();
        res.data.forEach(function (row) {
          w[row.course_slug] = w[row.course_slug] || {};
          var local = w[row.course_slug][row.lesson_id] || {};
          var merged = {}; var remote = row.fields || {};
          Object.keys(remote).forEach(function (k) { merged[k] = remote[k]; });
          Object.keys(local).forEach(function (k) { if (local[k]) merged[k] = local[k]; });
          w[row.course_slug][row.lesson_id] = merged;
        });
        lsSet(LS_WORKSHEETS, w); hydrateCourse();
      }, function () {});
  }

  /* ---------- downloads (gated; .b64.txt decode, direct PDF fallback) ---------- */
  function logDownload(slug) {
    var list = lsGet(LS_DOWNLOADS, []);
    list.push({ training_slug: slug, downloaded_at: new Date().toISOString(), email: user ? user.email : null });
    lsSet(LS_DOWNLOADS, list);
    if (sb && user && user.id !== "local") {
      sb.from("downloads").insert({ user_id: user.id, training_slug: slug }).then(function () {}, function () {});
    }
  }
  function triggerBlobDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
  }
  function doDownload(slug) {
    toast("Preparing your fillable PDF…");
    return fetch(ROOT + "downloads/" + slug + ".pdf.b64.txt", { cache: "no-cache" })
      .then(function (r) { if (!r.ok) throw new Error("b64 " + r.status); return r.text(); })
      .then(function (text) {
        var b64 = text.replace(/\s+/g, "");
        var bin = atob(b64);
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        triggerBlobDownload(new Blob([bytes], { type: "application/pdf" }), slug + ".pdf");
        logDownload(slug); lsDel(LS_PENDING);
        toast("Downloaded. Fill it in, save it, and send the saved file to your AI.");
      })
      .catch(function () {
        // No direct-PDF fallback in production (binary not in repo);
        // surface the failure and do not log a download that never happened.
        toast("Download failed — check your connection and tap Download again.");
      });
  }
  function requestDownload(slug) {
    if (user) return doDownload(slug);
    lsSet(LS_PENDING, slug);
    openAccountModal(slug);
    return Promise.resolve(false);
  }
  function maybePendingBanner() {
    var pending = lsGet(LS_PENDING, null);
    if (!pending || !user || document.querySelector(".t-pending")) return;
    var bar = document.createElement("div");
    bar.className = "t-pending"; bar.setAttribute("role", "status");
    bar.innerHTML = "<span>You're in" + (user.name ? ", " + esc(user.name.split(" ")[0]) : "") +
      ". Your fillable PDF is ready.</span>";
    var btn = document.createElement("button");
    btn.className = "t-btn t-btn-gold"; btn.type = "button"; btn.textContent = "Download the PDF";
    btn.addEventListener("click", function () { doDownload(pending); bar.remove(); });
    var x = document.createElement("button");
    x.className = "t-btn t-btn-ghost"; x.type = "button"; x.textContent = "Later";
    x.addEventListener("click", function () { lsDel(LS_PENDING); bar.remove(); });
    bar.appendChild(btn); bar.appendChild(x);
    document.body.insertBefore(bar, document.body.firstChild);
  }

  /* ---------- account modal ---------- */
  var modal = null, modalSource = null, loginOnly = false, pendingEmail = "";
  function buildModal() {
    modal = document.createElement("div");
    modal.className = "t-modal-backdrop"; modal.hidden = true;
    modal.innerHTML =
      '<div class="t-modal" role="dialog" aria-modal="true" aria-labelledby="t-modal-title">' +
      '<button type="button" class="t-modal-x" aria-label="Close">×</button>' +
      '<p class="t-kicker">Adyton Sacrarium · Free Forever</p>' +
      '<h2 id="t-modal-title">Create your free account</h2>' +
      '<p class="t-modal-sub">The training is free and always will be. Create a free account with your name and email to download the fillable PDF, save your worksheets, and track your progress. No card. No catch.</p>' +
      '<form class="t-form" novalidate>' +
      '<label class="t-field" data-name-field><span>Your name</span><input name="name" type="text" autocomplete="name" placeholder="Your name"></label>' +
      '<label class="t-field"><span>Email</span><input name="email" type="email" autocomplete="email" placeholder="you@example.com" required></label>' +
      '<p class="t-form-err" role="alert" hidden></p>' +
      '<button type="submit" class="t-btn t-btn-gold t-btn-block">Create free account &amp; download</button>' +
      '<button type="button" class="t-linklike" data-toggle-login>I already have an account — log me in</button>' +
      '</form>' +
      '<form class="t-form t-otp" hidden novalidate>' +
      '<p class="t-modal-sub">Check your email and click the sign-in link — it brings you right back here and your download will be ready. If your email also shows a 6-digit code, you can enter it here instead:</p>' +
      '<label class="t-field"><span>Sign-in code</span><input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" placeholder="123456"></label>' +
      '<p class="t-form-err" role="alert" hidden></p>' +
      '<button type="submit" class="t-btn t-btn-gold t-btn-block">Verify code &amp; continue</button>' +
      '</form>' +
      '<p class="t-fineprint">We keep your name and email so James can let you know when new trainings land in the vault. Nothing is sold. Ever.</p>' +
      "</div>";
    document.body.appendChild(modal);
    modal.querySelector(".t-modal-x").addEventListener("click", closeAccountModal);
    modal.addEventListener("click", function (e) { if (e.target === modal) closeAccountModal(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !modal.hidden) closeAccountModal(); });
    modal.querySelector("[data-toggle-login]").addEventListener("click", function () {
      loginOnly = !loginOnly; syncModalMode();
    });
    modal.querySelector(".t-form").addEventListener("submit", onAccountSubmit);
    modal.querySelector(".t-otp").addEventListener("submit", onOtpSubmit);
  }
  function syncModalMode() {
    if (!modal) return;
    modal.querySelector("[data-name-field]").hidden = loginOnly;
    modal.querySelector("#t-modal-title").textContent = loginOnly ? "Welcome back" : "Create your free account";
    modal.querySelector('.t-form button[type="submit"]').textContent =
      loginOnly ? "Email me a sign-in link" : "Create free account & download";
    modal.querySelector("[data-toggle-login]").textContent =
      loginOnly ? "New here — create a free account" : "I already have an account — log me in";
  }
  function openAccountModal(source) {
    if (!modal) buildModal();
    modalSource = source || pageSlug || null;
    loginOnly = false; syncModalMode();
    modal.querySelector(".t-otp").hidden = true;
    modal.querySelector(".t-form").hidden = false;
    modal.hidden = false;
    document.body.classList.add("t-modal-open");
    var first = modal.querySelector('input[name="name"]');
    setTimeout(function () { first.focus(); }, 30);
  }
  function closeAccountModal() {
    if (modal) modal.hidden = true;
    document.body.classList.remove("t-modal-open");
  }
  function formError(form, msg) {
    var el = form.querySelector(".t-form-err");
    el.textContent = msg; el.hidden = !msg;
  }
  function finishAccount() {
    closeAccountModal();
    var pending = lsGet(LS_PENDING, null);
    if (pending) doDownload(pending);
    else toast("You're in. Welcome to the vault.");
  }
  function onAccountSubmit(e) {
    e.preventDefault();
    var form = e.target;
    var name = form.querySelector('input[name="name"]').value.trim();
    var email = form.querySelector('input[name="email"]').value.trim().toLowerCase();
    if (!loginOnly && name.length < 2) return formError(form, "Please add your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return formError(form, "Please enter a valid email address.");
    formError(form, "");
    var btn = form.querySelector('button[type="submit"]');
    btn.disabled = true; btn.textContent = "One moment…";
    var done = function () { btn.disabled = false; syncModalMode(); };

    if (supabaseConfigured && sb) {
      pendingEmail = email;
      sb.auth.signInWithOtp({
        email: email,
        options: {
          shouldCreateUser: true,
          emailRedirectTo: location.href.split("#")[0],
          data: { name: name || undefined, source_training: modalSource || undefined }
        }
      }).then(function (res) {
        done();
        if (res && res.error) throw res.error;
        form.hidden = true;
        modal.querySelector(".t-otp").hidden = false;
        toast("Sign-in link sent to " + email + ".");
        modal.querySelector('input[name="code"]').focus();
      }).catch(function () {
        // Backend configured but sign-in email failed (e.g. rate limit).
        // Do NOT silently create a local account — that bypasses lead
        // capture. Tell them plainly so they can retry.
        done();
        formError(form, "We couldn't send your sign-in email just now. Wait a minute and try again — your download will be waiting.");
      });
    } else {
      done(); setLocalAccount(name || email.split("@")[0], email, modalSource); finishAccount();
    }
  }
  function onOtpSubmit(e) {
    e.preventDefault();
    var form = e.target;
    var code = form.querySelector('input[name="code"]').value.trim();
    if (!code) return formError(form, "Click the sign-in link in your email, or enter the code if your email shows one.");
    formError(form, "");
    sb.auth.verifyOtp({ email: pendingEmail, token: code, type: "email" }).then(function (res) {
      if (res && res.error) throw res.error;
      if (res && res.data && res.data.user) { mode = "supabase"; user = userFromSupabase(res.data.user); afterLogin(); emit(); }
      finishAccount();
    }).catch(function () { formError(form, "That code didn't work. Check the email and try again, or click the sign-in link instead."); });
  }
  function logout() {
    var finish = function () { user = null; syncedFor = null; lsDel(LS_ACCOUNT); lsDel(LS_PENDING); emit(); toast("Logged out. Your progress stays saved on this device."); };
    if (sb && mode === "supabase") sb.auth.signOut().then(finish, finish); else finish();
  }

  /* ---------- account bars + summaries ---------- */
  function renderAccountBars() {
    document.querySelectorAll("[data-account-bar]").forEach(function (bar) {
      if (user) {
        bar.innerHTML = '<span class="t-whoami">Signed in as <b>' + esc(user.name || user.email) + "</b>" +
          (user.name ? ' <span class="t-dim">(' + esc(user.email) + ")</span>" : "") + "</span>" +
          '<button type="button" class="t-btn t-btn-ghost" data-logout>Log out</button>';
        bar.querySelector("[data-logout]").addEventListener("click", logout);
      } else {
        bar.innerHTML = '<span class="t-whoami">Free forever — create a free account to download the fillable PDFs.</span>' +
          '<button type="button" class="t-btn t-btn-gold" data-open-account>Create free account</button>' +
          '<button type="button" class="t-btn t-btn-ghost" data-open-login>Log in</button>';
        bar.querySelector("[data-open-account]").addEventListener("click", function () { openAccountModal(pageSlug); });
        bar.querySelector("[data-open-login]").addEventListener("click", function () { openAccountModal(pageSlug); loginOnly = true; syncModalMode(); });
      }
    });
    document.querySelectorAll("[data-mode-note]").forEach(function (el) {
      el.textContent = mode === "supabase"
        ? "Account, progress, and worksheets sync to your training account."
        : "Local preview mode: your account, progress, and worksheets are saved in this browser only.";
    });
  }
  function renderSummaries() {
    document.querySelectorAll("[data-progress-summary]").forEach(function (el) {
      var slug = el.getAttribute("data-progress-summary");
      var total = parseInt(el.getAttribute("data-total") || "0", 10);
      if (!user || !total) { el.hidden = true; return; }
      var done = completedCount(slug);
      var pct = Math.round((done / total) * 100);
      el.hidden = false;
      el.innerHTML = '<div class="t-progress-row"><span>Your progress: <b>' + done + " / " + total +
        " lessons</b> (" + pct + '%)</span></div><div class="t-progress" role="progressbar" aria-valuenow="' + pct +
        '" aria-valuemin="0" aria-valuemax="100"><span style="width:' + pct + '%"></span></div>';
    });
  }

  /* ---------- course page ---------- */
  function lessonEls() { return Array.prototype.slice.call(document.querySelectorAll("[data-lesson]")); }
  function collectFields(lessonEl) {
    var fields = {};
    lessonEl.querySelectorAll("[data-field]").forEach(function (input) { fields[input.getAttribute("data-field")] = input.value; });
    return fields;
  }
  function hydrateCourse() {
    if (!courseSlug) return;
    lessonEls().forEach(function (el) {
      var lid = el.getAttribute("data-lesson-id");
      var saved = getWorksheet(courseSlug, lid);
      el.querySelectorAll("[data-field]").forEach(function (input) {
        var v = saved[input.getAttribute("data-field")];
        if (typeof v === "string" && document.activeElement !== input) input.value = v;
      });
      var box = el.querySelector("[data-checkpoint]");
      if (box) box.checked = isComplete(courseSlug, lid);
      el.classList.toggle("t-done", isComplete(courseSlug, lid));
      var badge = el.querySelector("[data-done-badge]");
      if (badge) badge.hidden = !isComplete(courseSlug, lid);
    });
  }
  function updateCourseProgress() {
    var els = lessonEls(); if (!els.length || !courseSlug) return;
    var done = els.filter(function (el) { return isComplete(courseSlug, el.getAttribute("data-lesson-id")); }).length;
    var pct = Math.round((done / els.length) * 100);
    document.querySelectorAll("[data-progress-bar]").forEach(function (bar) {
      bar.setAttribute("aria-valuenow", pct);
      var fill = bar.querySelector("span"); if (fill) fill.style.width = pct + "%";
    });
    document.querySelectorAll("[data-progress-text]").forEach(function (el) {
      el.textContent = done + " / " + els.length + " lessons complete (" + pct + "%)" +
        (done === els.length ? " — course complete. The vault is yours." : "");
    });
  }
  function filledPacket(lessonEl) {
    var pre = lessonEl.querySelector("[data-packet]");
    var packet = pre ? pre.textContent.trim() : "";
    var fields = collectFields(lessonEl);
    var answers = [];
    lessonEl.querySelectorAll("[data-field]").forEach(function (input) {
      var label = input.getAttribute("data-label") || input.getAttribute("data-field");
      var val = (fields[input.getAttribute("data-field")] || "").trim();
      answers.push(label + ": " + (val || "(not filled in yet)"));
      // Replace [LABEL] / [FIELD_NAME] placeholders when the student filled them.
      [label, input.getAttribute("data-field")].forEach(function (key) {
        if (!key || !val) return;
        var re = new RegExp("\\[" + key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\]", "gi");
        packet = packet.replace(re, val);
      });
    });
    if (/\[paste[^\]]*\]/i.test(packet)) {
      packet = packet.replace(/\[paste[^\]]*\]/gi, "\n" + answers.join("\n") + "\n");
    }
    return { packet: packet, answers: answers };
  }
  function lessonMarkdown(lessonEl) {
    var title = lessonEl.getAttribute("data-lesson-title") || "Lesson";
    var filled = filledPacket(lessonEl);
    var md = "## " + title + "\n\n### My worksheet\n\n" +
      filled.answers.map(function (a) { return "- " + a; }).join("\n") + "\n";
    if (filled.packet) md += "\n### Send this to your AI\n\n```text\n" + filled.packet + "\n```\n";
    var checkpoint = lessonEl.querySelector("[data-checkpoint-text]");
    if (checkpoint) md += "\n### Checkpoint\n\n" + checkpoint.textContent.trim() +
      "\n\nStatus: " + (isComplete(courseSlug, lessonEl.getAttribute("data-lesson-id")) ? "complete ✓" : "not yet") + "\n";
    return md;
  }
  function downloadText(filename, text) {
    triggerBlobDownload(new Blob([text], { type: "text/markdown" }), filename);
  }
  function copyText(text, btn) {
    var done = function () {
      if (!btn) return;
      var old = btn.textContent; btn.textContent = "Copied ✓";
      setTimeout(function () { btn.textContent = old; }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    ta.remove();
  }
  function wireCourse() {
    if (!courseSlug || !lessonEls().length) return;
    hydrateCourse(); updateCourseProgress();
    lessonEls().forEach(function (el) {
      var lid = el.getAttribute("data-lesson-id");
      el.querySelectorAll("[data-field]").forEach(function (input) {
        var save = function () {
          saveWorksheet(courseSlug, lid, collectFields(el));
          var note = el.querySelector("[data-saved-note]");
          if (note) { note.textContent = "Saved ✓ " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }
        };
        input.addEventListener("input", save);
        input.addEventListener("change", save);
      });
      var box = el.querySelector("[data-checkpoint]");
      if (box) box.addEventListener("change", function () {
        setComplete(courseSlug, lid, box.checked); hydrateCourse();
        if (box.checked) toast("Checkpoint passed. " + completedCount(courseSlug) + " lesson(s) complete.");
      });
      var copyBtn = el.querySelector("[data-copy-packet]");
      if (copyBtn) copyBtn.addEventListener("click", function () { copyText(filledPacket(el).packet, copyBtn); });
      var exportBtn = el.querySelector("[data-export-lesson]");
      if (exportBtn) exportBtn.addEventListener("click", function () {
        var courseTitle = document.body.getAttribute("data-course-title") || courseSlug;
        downloadText(courseSlug + "-lesson-" + lid + "-for-my-ai.md",
          "# " + courseTitle + " — packet for my AI\n\n" + lessonMarkdown(el));
        toast("Lesson packet downloaded — send it to your AI.");
      });
    });
    document.querySelectorAll("[data-export-course]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var courseTitle = document.body.getAttribute("data-course-title") || courseSlug;
        var md = "# " + courseTitle + "\n\nPart of the knowledge within the Adyton Sacrarium — Your Friend James Reynolds.\n" +
          "My filled worksheets and send-to-your-AI packets for the whole course.\n\n" +
          lessonEls().map(lessonMarkdown).join("\n---\n\n");
        downloadText(courseSlug + "-full-course-for-my-ai.md", md);
        toast("Full course packet downloaded — send it to your AI.");
      });
    });
    document.querySelectorAll("[data-resume]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var next = lessonEls().filter(function (el) { return !isComplete(courseSlug, el.getAttribute("data-lesson-id")); })[0]
          || lessonEls()[0];
        if (!next) return;
        if (next.tagName === "DETAILS") next.open = true;
        next.scrollIntoView({ behavior: "smooth", block: "start" });
        toast("Resume: " + (next.getAttribute("data-lesson-title") || "next lesson"));
      });
    });
    document.querySelectorAll("[data-open-all]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var anyClosed = lessonEls().some(function (el) { return el.tagName === "DETAILS" && !el.open; });
        lessonEls().forEach(function (el) { if (el.tagName === "DETAILS") el.open = anyClosed; });
        btn.textContent = anyClosed ? "Collapse all lessons" : "Expand all lessons";
      });
    });
    // Deep link: #lesson-1-2 opens that lesson.
    if (location.hash.indexOf("#lesson-") === 0) {
      var target = document.getElementById(location.hash.slice(1));
      if (target && target.tagName === "DETAILS") target.open = true;
    }
  }

  /* ---------- wire global buttons ---------- */
  function wireDownloads() {
    document.querySelectorAll("[data-download]").forEach(function (btn) {
      btn.addEventListener("click", function () { requestDownload(btn.getAttribute("data-download")); });
    });
  }

  /* ---------- init ---------- */
  function init() {
    if (!user && !supabaseConfigured && localAccount()) user = localAccount();
    renderAccountBars(); renderSummaries(); wireDownloads(); wireCourse();
    initSupabase().then(function () {
      emit(); maybePendingBanner(); readyResolve({ user: user, mode: mode });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  window.Training = {
    ready: ready,
    getUser: function () { return user; },
    getMode: function () { return mode; },
    openAccount: openAccountModal,
    logout: logout,
    download: requestDownload,
    isComplete: isComplete,
    setComplete: setComplete,
    completedCount: completedCount,
    getWorksheet: getWorksheet,
    saveWorksheet: saveWorksheet,
    onChange: function (fn) { listeners.push(fn); }
  };
})();
