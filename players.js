// The saved directory is independent of the ten seats. Only Apply changes the lineup.
(() => {
  "use strict";
  const dialog = $("directory");
  const input = $("directory-input");
  const search = $("directory-search");
  const list = $("directory-rows");
  const apply = $("directory-apply");
  const feedback = text => $("directory-feedback").textContent = text;
  let players = [];
  let chosen = new Set();
  let self = "";

  function updateCount() {
    const n = chosen.size;
    $("directory-count").textContent = "Сегодня " + n + " из 10";
    $("directory-clear").disabled = !n;
    apply.disabled = n < 2 || n > 10 || !self;
    $("directory-hint").textContent = !players.length ? "Имена сохраняются сразу. Выбрать состав можно позже."
      : n < 2 ? "За столом от 2 до 10 игроков, включая вас."
      : !self ? "Нажмите «Я» рядом со своим именем."
      : "После посадки перетащите имена и выберите дилера.";
    for (const row of list.querySelectorAll(".player-row")) {
      const checked = chosen.has(row.dataset.key);
      const box = row.querySelector("input");
      box.checked = checked;
      box.disabled = !checked && n === 10;
      row.querySelector(".mark-me").setAttribute("aria-pressed", String(self === row.dataset.key));
    }
  }

  function selectPlayer(key, checked) {
    if (checked && !chosen.has(key) && chosen.size >= 10) {
      feedback("Все 10 мест заняты. Снимите отметку у одного из игроков.");
      return false;
    }
    if (checked) {
      chosen.add(key);
      if (!self && key === nickname(names[me])) self = key;
    } else {
      chosen.delete(key);
      if (self === key) self = "";
    }
    feedback("");
    return true;
  }

  function persist() {
    roster = [...players];
    renderActions();
    renderRows();
  }

  function changeName(name) {
    const value = prompt("Имя или уникальный ник", name);
    if (value === null) return;
    const updated = value.trim();
    const old = nickname(name);
    const key = nickname(updated);
    if (!key || updated.length > 24) return feedback("Укажите имя длиной от 1 до 24 символов.");
    if (old !== key && players.some(n => nickname(n) === key)) return feedback("Такое имя уже есть. Укажите другой ник.");
    players = players.map(n => nickname(n) === old ? updated : n);
    names = names.map(n => nickname(n) === old ? updated : n);
    if (backup) backup.names = backup.names.map(n => nickname(n) === old ? updated : n);
    if (self === old) self = key;
    chosen = new Set([...chosen].map(k => k === old ? key : k));
    roster = [...players];
    renderNames();
    updateNames();
    search.value = "";
    feedback("Имя изменено.");
    renderRows();
  }

  function removePlayer(name) {
    const key = nickname(name);
    if (names.slice(0,playerCount).some(n => nickname(n) === key)) {
      return feedback("Игрок за столом. Сначала рассадите состав без него.");
    }
    if (!confirm("Убрать «" + name + "» из общего списка?")) return;
    players = players.filter(n => nickname(n) !== key);
    names = names.map(n => nickname(n) === key ? "" : n);
    selectPlayer(key, false);
    persist();
    feedback("Игрок удалён из списка.");
  }

  function control(label, text, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "action";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.textContent = text;
    button.onclick = action;
    return button;
  }

  function renderRows() {
    const filter = nickname(search.value);
    const matches = players.filter(name => nickname(name).includes(filter));
    list.replaceChildren();
    for (const name of matches) {
      const key = nickname(name);
      const row = document.createElement("div");
      row.className = "player-row";
      row.dataset.key = key;
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.onchange = () => {
        selectPlayer(key, box.checked);
        updateCount();
      };
      label.append(box, name);
      const mine = control("Это я · " + name, "Я", () => {
        if (selectPlayer(key,true)) self = key;
        updateCount();
      });
      mine.classList.add("mark-me");
      const edit = control("Переименовать · " + name, "✎", () => changeName(name));
      const remove = control("Убрать из списка · " + name, "×", () => removePlayer(name));
      row.append(label, mine, edit, remove);
      list.append(row);
    }
    if (!matches.length) {
      const empty = document.createElement("p");
      empty.id = "directory-empty";
      empty.textContent = players.length ? "Игрок не найден" : "Здесь появятся ваши игроки";
      list.append(empty);
    }
    search.hidden = players.length < 6 && !search.value;
    updateCount();
  }

  $("roster-open").onclick = () => {
    if (demo) return;
    players = allPlayers();
    chosen = new Set(names.slice(0,playerCount).map(nickname).filter(Boolean));
    self = nickname(names[me]);
    input.value = search.value = "";
    feedback("");
    renderRows();
    dialog.showModal();
    list.scrollTop = 0;
  };
  $("directory-close").onclick = () => dialog.close();
  $("directory-clear").onclick = () => {
    chosen.clear();
    self = "";
    search.value = "";
    feedback("");
    renderRows();
  };
  search.oninput = () => {
    renderRows();
    list.scrollTop = 0;
  };
  input.onkeydown = event => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      $("directory-add").requestSubmit();
    }
  };
  $("directory-add").onsubmit = event => {
    event.preventDefault();
    const entries = input.value.split(/[\r\n,;]+/).map(s => s.trim()).filter(Boolean);
    if (!entries.length) return feedback("Введите имя или вставьте список.");
    if (entries.some(name => name.length > 24)) return feedback("Сократите длинные имена до 24 символов.");
    const keys = new Set(players.map(nickname));
    const added = [];
    for (const name of entries) {
      const key = nickname(name);
      if (keys.has(key)) continue;
      keys.add(key);
      added.push(name);
    }
    if (!added.length) return feedback("Эти имена уже есть в списке. Тёзкам добавьте разные ники.");
    if (new Blob([JSON.stringify([...players,...added])]).size + keys.size > 262144) {
      return feedback("Общий список слишком большой. Удалите ненужные записи.");
    }
    players = players.concat(added);
    input.value = search.value = "";
    persist();
    feedback("Добавлено игроков · " + added.length + (entries.length > added.length ? ". Повторы пропущены." : ""));
    list.scrollTop = list.scrollHeight;
    if (!matchMedia("(pointer: coarse)").matches) input.focus();
  };

  function handStarted() {
    return cards.some(Boolean) || Object.values(bets).some(row =>
      row.bank || row.hero || row.call || row.stack || row.eligible || row.closed || row.paid ||
      Object.values(row.opponents).some(Boolean) || Object.values(row.folded).some(Boolean));
  }

  apply.onclick = () => {
    if (apply.disabled) return;
    const byKey = new Map(players.map(n => [nickname(n), n]));
    const order = [...chosen];
    const current = names.slice(0,playerCount).map(nickname);
    const sameLineup = current.length === order.length && current.every((n,i) => n === order[i]) && self === current[me];
    if (!sameLineup) {
      if (handStarted() && !confirm("Начать с новым составом? Карты и ставки сбросятся. Блайнды сохранятся. Прежнюю раздачу можно вернуть кнопкой «Вернуть».")) return;
      backup = structuredClone(snapshot());
      clearHand();
      dealer = Math.max(0, order.indexOf(current[dealer]));
      me = order.indexOf(self);
      playerCount = order.length;
      $("table-size").value = playerCount;
      names = Array.from({length:10}, (_,i) => byKey.get(order[i]) || "");
    }
    roster = [...players];
    dialog.close();
    $("seat-settings").open = false;
    showStreet(PREFLOP);
    $("positions").scrollIntoView({block:"nearest"});
  };
})();
