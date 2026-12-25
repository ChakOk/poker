// The Supabase publishable key is public. PostgreSQL policies enforce ownership.
(() => {
  "use strict";
  const projectUrl = "https://zqozidvgwztncmoqyaww.supabase.co";
  const publicKey = "sb_publishable_GaMI__-tgB90FKSMvLGy2g_UlcxjnFX";
  const home = "https://chakok.github.io/poker/";
  const dialog = $("account");
  const message = text => $("auth-message").textContent = text;
  function status(text, warning = false) {
    $("sync-status").textContent = $("profile-state").textContent = text;
    $("directory-sync").textContent = text === "Сохранено в облаке" ? "Список в облаке" : text;
    $("sync-status").dataset.warning = String(warning);
  }
  if (!window.supabase) {
    status("Вход недоступен. Обновите страницу.", true);
    return;
  }
  const client = window.supabase.createClient(projectUrl, publicKey, {
    auth: { storageKey: "holdem.session.v1", flowType: "pkce" },
    db: { timeout: 12000 }
  });
  const table = () => client.from("holdem_hands");
  const string = x => typeof x === "string";
  const plain = x => x && typeof x === "object" && !Array.isArray(x);
  const betMap = (x, type) => plain(x) && Object.entries(x).every(([i,v]) => /^\d$/.test(i) && typeof v === type);
  function valid(h) {
    if (!plain(h) || !Number.isInteger(h.playerCount) || h.playerCount < 2 || h.playerCount > 10) return false;
    const seat = i => Number.isInteger(i) && i >= 0 && i < h.playerCount;
    if (!seat(h.me) || !seat(h.dealer) || ![-1,0,1,2].includes(h.street)) return false;
    if (h.roster !== undefined && (!Array.isArray(h.roster) || !h.roster.every(string))) return false;
    if (!Array.isArray(h.names) || h.names.length !== 10 || !h.names.every(string)) return false;
    if (!string(h.bigBlind) || !string(h.smallBlind) || !Array.isArray(h.selectedTargets) || h.selectedTargets.length !== 3) return false;
    if (!Array.isArray(h.cards) || h.cards.length !== 7 || !h.cards.every(id => id === null || deck.some(c => c.id === id))) return false;
    const known = h.cards.filter(Boolean);
    if (new Set(known).size !== known.length || !plain(h.bets)) return false;
    return [-1,0,1,2].every(i => {
      const row = h.bets[i];
      return plain(row) && [row.bank,row.hero,row.call,row.stack,row.eligible].every(string)
        && betMap(row.opponents, "string") && betMap(row.folded, "boolean")
        && (row.paid === null || Number.isSafeInteger(row.paid)) && typeof row.closed === "boolean"
        && (row.mode === null || [...preflopModels,...postflopModels].some(([m]) => m === row.mode))
        && (row.bluffs === null || string(row.bluffs)) && ["open","reraise"].includes(row.raiseStage);
    });
  }

  // jsonb may reorder keys. Compare values, not the database's serialization.
  const signature = value => JSON.stringify(value, (_,v) => plain(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])) : v);
  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }
  let account = null;
  let mode = "login";
  let timer;
  function cache(a) {
    try {
      localStorage.setItem(a.key, JSON.stringify({hand:a.hand, revision:a.revision, dirty:a.dirty}));
      $("saved").textContent = "На устройстве есть копия раздачи.";
    } catch {
      $("saved").textContent = "Хранилище браузера недоступно. Дождитесь сохранения в облаке.";
    }
  }
  function display(hand) {
    if (demo) {
      beforeDemo = structuredClone(hand);
      return;
    }
    backup = null;
    restoreHand(structuredClone(hand));
    showStreet(street);
  }
  function describe(h) {
    return (h.roster?.length ?? 0) + " в списке · " + h.playerCount + " мест · ББ " + (h.bigBlind || "—") + " · " + streets[h.street+1] + " · " +
      (h.cards.filter(Boolean).join(" ") || "без карт");
  }
  function conflict(a, remote) {
    a.conflict = remote;
    $("resolve").hidden = false;
    $("compare-hands").textContent = "В облаке — " + describe(remote.hand) + ". Здесь — " + describe(a.hand) + ".";
    status("Выберите версию раздачи", true);
    if ($("directory").open) $("directory").close();
    if (dialog.open && mode !== "change") dialog.close();
  }
  function accept(a, remote) {
    const changed = signature(a.hand) !== signature(remote.hand);
    a.hand = remote.hand;
    a.revision = remote.revision;
    a.dirty = false;
    a.conflict = null;
    $("resolve").hidden = true;
    if (changed) display(a.hand);
    cache(a);
    status("Сохранено в облаке");
  }
  function schedule(delay = 450) {
    clearTimeout(timer);
    timer = setTimeout(sync, delay);
  }
  function edit(hand) {
    const a = account;
    if (!a || signature(hand) === signature(a.hand)) return;
    a.hand = structuredClone(hand);
    a.dirty = true;
    cache(a);
    if (a.conflict) return conflict(a,a.conflict);
    status("Сохраняю…");
    schedule();
  }
  async function sync() {
    const a = account;
    if (!a || a.busy || a.conflict || demo) return;
    a.busy = true;
    let retry = false;
    try {
      if (!a.loaded || !a.dirty) {
        const { data:row, error } = await table().select("hand,roster,revision").eq("user_id", a.id).maybeSingle();
        const data = row && { revision:row.revision, hand:{ ...row.hand, roster:row.roster ?? [] } };
        if (account !== a) return;
        if (error) throw error;
        if (data && !valid(data.hand)) {
          status("Формат раздачи не поддерживается", true);
          return;
        }
        a.loaded = true;
        if (data && (!a.dirty || signature(a.hand) === signature(data.hand))) return accept(a,data);
        if (data && data.revision !== a.revision) return conflict(a,data);
        if (!data) {
          a.revision = 0;
          a.dirty = true;
        }
      }
      const sent = a.hand;
      if (!valid(sent)) return status("Проверьте данные стола", true);
      // Compare and swap. A stale phone must never silently overwrite the desktop.
      const { roster, ...hand } = sent;
      const query = a.revision
        ? table().update({ hand, roster, revision:a.revision+1 }).eq("user_id",a.id).eq("revision",a.revision)
        : table().insert({ user_id:a.id, hand, roster });
      const { data, error } = await query.select("revision").maybeSingle();
      if (account !== a) return;
      if (error && error.code !== "23505") throw error;
      if (!data) {
        a.loaded = false;
        retry = true;
        return;
      }
      // A guest hand has moved into an empty account. Never offer it to a second account.
      if (a.revision === 0 && signature(read(storageKey)) === signature(a.importedGuest)) {
        try { localStorage.removeItem(storageKey); } catch { /* Storage unavailable. */ }
      }
      a.revision = data.revision;
      a.dirty = sent !== a.hand;
      cache(a);
      retry = a.dirty;
      if (!a.dirty) status("Сохранено в облаке");
    } catch {
      if (account === a) {
        a.loaded = false;
        status("Нет синхронизации · повторим позже", true);
        retry = true;
      }
    } finally {
      a.busy = false;
      if (account === a && retry) schedule(a.loaded ? 100 : 3500);
    }
  }
  $("use-server").onclick = () => accept(account,account.conflict);
  $("use-device").onclick = () => {
    account.revision = account.conflict.revision;
    account.conflict = null;
    $("resolve").hidden = true;
    cache(account);
    status("Сохраняю…");
    sync();
  };
  $("sync-now").onclick = () => {
    if (account.conflict) return dialog.close();
    if (demo) return message("Закройте пример, чтобы обновить свою раздачу.");
    status("Проверяю облако…");
    sync();
  };
  $("copy-address").onclick = async () => {
    try { await navigator.clipboard.writeText(home); message("Адрес скопирован. На телефоне войдите в свой аккаунт."); }
    catch { message(home); }
  };
  window.addEventListener("online", sync);
  window.addEventListener("focus", sync);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden || account?.dirty) sync();
  });
  setInterval(() => { if (!document.hidden && account && !account.busy) sync(); }, 12000);

  function form(next) {
    mode = next;
    message("");
    const profile = next === "profile";
    const labels = { login:"Войти", signup:"Создать аккаунт", reset:"Прислать ссылку", change:"Сохранить пароль", profile:"Мой аккаунт" };
    $("account-title").textContent = next === "reset" ? "Восстановление" : next === "change" ? "Новый пароль" : labels[next];
    $("auth-submit").textContent = labels[next];
    $("profile").hidden = !profile;
    $("auth-form").hidden = profile;
    $("forgot").hidden = next !== "login";
    $("auth-toggle").hidden = next === "change";
    $("auth-toggle").textContent = next === "login" ? "Создать аккаунт" : "Уже есть аккаунт";
    $("email-field").hidden = $("email").disabled = next === "change";
    $("password-field").hidden = $("password").disabled = next === "reset";
    $("password").value = "";
    $("password").autocomplete = next === "login" ? "current-password" : "new-password";
    $("password").minLength = next === "login" ? 1 : 8;
    $("auth-description").textContent = ({
      login:"На компьютере и телефоне войдите с одной почтой. Сохранённая раздача загрузится автоматически.",
      signup:"При первом входе стол и текущая раздача с этого устройства сохранятся в облаке. Используйте почту участника проекта Poker и пароль от 8 символов.",
      reset:"Откройте ссылку из письма в этом же браузере.",
      change:"Придумайте новый пароль от 8 символов."
    })[next] || "";
  }
  $("account-open").onclick = () => {
    form(mode === "change" ? "change" : account ? "profile" : "login");
    dialog.showModal();
  };
  $("account-close").onclick = () => dialog.close();
  dialog.onclose = () => { $("password").value = ""; };
  $("auth-toggle").onclick = () => form(mode === "login" ? "signup" : "login");
  $("forgot").onclick = () => form("reset");

  function errorText(error) {
    if (error.status === 429) return "Слишком много попыток. Попробуйте позже.";
    return ({
      invalid_credentials:"Проверьте почту и пароль.",
      email_not_confirmed:"Сначала подтвердите почту по ссылке из письма.",
      email_address_not_authorized:"Для регистрации используйте почту участника проекта Supabase.",
      user_already_exists:"Аккаунт уже существует. Войдите с паролем.",
      weak_password:"Выберите более надёжный пароль.",
      same_password:"Новый пароль должен отличаться от старого."
    })[error.code] || "Не удалось выполнить запрос. Проверьте подключение и повторите.";
  }
  $("auth-form").onsubmit = async event => {
    event.preventDefault();
    const action = mode;
    const email = $("email").value.trim();
    const password = $("password").value;
    $("auth-submit").disabled = true;
    message("Подождите…");
    try {
      let response;
      if (action === "signup") response = await client.auth.signUp({email,password,options:{emailRedirectTo:home}});
      if (action === "login") response = await client.auth.signInWithPassword({email,password});
      if (action === "reset") response = await client.auth.resetPasswordForEmail(email,{redirectTo:home});
      if (action === "change") response = await client.auth.updateUser({password});
      if (response.error) throw response.error;
      if (action === "reset" || (action === "signup" && !response.data.session)) {
        form("login");
        message(action === "reset" ? "Проверьте почту и откройте ссылку здесь."
          : "Подтвердите почту по ссылке из письма. Затем вернитесь сюда и войдите.");
      } else {
        mode = "profile";
        dialog.close();
      }
    } catch (error) { message(errorText(error)); }
    finally { $("auth-submit").disabled = false; }
  };
  $("sign-out").onclick = async () => {
    if (account?.dirty && !confirm("Изменения ещё не попали в облако. Выйти и сохранить их в этом браузере до следующего входа?")) return;
    const { error } = await client.auth.signOut({scope:"local"});
    if (error) message("Не удалось выйти. Проверьте подключение.");
    else dialog.close();
  };
  function switchUser(user) {
    if ((user?.id ?? null) === (account?.id ?? null)) return;
    clearTimeout(timer);
    $("resolve").hidden = true;
    if (account) {
      if (!account.dirty) {
        try { localStorage.removeItem(account.key); } catch { /* Optional local cache. */ }
      }
      account = null;
      saveAccountHand = null;
      demo = false;
      beforeDemo = null;
      const guest = read(storageKey);
      display(valid(guest) ? guest : initialHand);
    }
    $("account-email").textContent = user?.email || "";
    $("account-label").textContent = user ? "Аккаунт" : "Войти";
    $("email").value = "";
    if (!user) {
      status("На этом устройстве");
      form("login");
      return;
    }
    const key = "holdem.cloud.v1." + user.id;
    const local = read(key);
    const cached = valid(local?.hand) && Number.isSafeInteger(local.revision);
    account = {
      key, id:user.id, importedGuest:cached ? null : read(storageKey), loaded:false, busy:false, conflict:null,
      revision:cached ? local.revision : 0, dirty:cached && local.dirty === true,
      hand:structuredClone(cached ? {roster:[], ...local.hand} : demo ? beforeDemo : snapshot())
    };
    saveAccountHand = edit;
    backup = null;
    if (demo) { demo = false; beforeDemo = null; }
    display(account.hand);
    form("profile");
    status("Загружаю раздачу…");
    schedule(0);
  }
  client.auth.onAuthStateChange((event,session) => {
    // Defer all further calls until the Supabase session lock is released.
    setTimeout(() => {
      switchUser(session?.user);
      $("account-open").disabled = false;
      if (event === "PASSWORD_RECOVERY") {
        form("change");
        if (!dialog.open) dialog.showModal();
      }
    },0);
  });
})();
