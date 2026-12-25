// Run from the repository root with Node and Playwright installed.
// Isolated browser contexts use the shipped Supabase SDK with a local, deterministic HTTP fixture.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = "https://holdem.test/";
const db = new Map();
const errors = [];
const user = {id:"11111111-1111-4111-8111-111111111111", email:"test@example.invalid",aud:"authenticated"};
async function device(browser,width) {
  const page = await browser.newPage({viewport:{width,height:820}});
  page.setDefaultTimeout(5000);
  page.on("pageerror", e => errors.push(e.message));
  let offline = false;
  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin+"/" === root) {
      const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      return route.fulfill({path:path.resolve(file)});
    }
    const send = (json, status=200) => route.fulfill({status,json,headers:{"access-control-allow-origin":"*"}});
    if (url.pathname === "/auth/v1/token") {
      const body = req.postDataJSON();
      if (body.email !== user.email) return send({code:"invalid_credentials",message:"Invalid login credentials"},400);
      return send({access_token:"test-session",refresh_token:"fixture",expires_in:3600,token_type:"bearer",user});
    }
    if (url.pathname === "/auth/v1/logout") return send({});
    if (url.pathname === "/auth/v1/user") return send(user);
    if (url.pathname === "/auth/v1/signup") return send(user);
    if (url.pathname !== "/rest/v1/holdem_hands") return route.abort();
    if (offline) return route.abort();
    assert.equal(req.headers().authorization,"Bearer test-session");
    const old = db.get(user.id);
    if (req.method() === "GET") return send(old ? [old] : []);
    const body = req.postDataJSON();
    if (req.method() === "POST") {
      if (old) return send({code:"23505"},409);
      assert.equal(body.user_id,user.id);
      db.set(user.id,{hand:body.hand,roster:body.roster,revision:1});
    } else {
      assert.equal(req.method(),"PATCH");
      assert.equal(url.searchParams.get("user_id"),"eq."+user.id);
      if (url.searchParams.get("revision") !== "eq."+old.revision) return send([]);
      assert.equal(body.revision,old.revision+1);
      db.set(user.id,body);
    }
    return send([{revision:db.get(user.id).revision}]);
  });
  await page.goto(root);
  async function login() {
    await page.click("#account-open");
    await page.fill("#email",user.email);
    await page.fill("#password","fixture-only");
    await page.click("#auth-submit");
    await saved();
  }
  async function saved() {
    await page.waitForSelector('#sync-status:text-is("Сохранено в облаке")');
  }
  async function refresh() {
    await page.click("#account-open");
    await page.click("#sync-now");
    await saved();
    await page.click("#account-close");
  }
  return {page,login,refresh,saved,offline(value){offline=value;}};
}
(async()=>{
  const browser=await chromium.launch();
  try {
    const pc=await device(browser,1200);
    const phone=await device(browser,375);
    await pc.page.fill("#big-blind","20");
    await pc.page.click("#seat-settings > summary");
    await pc.page.fill("#seat-names input[type=text] >> nth=1","Игрок");
    await pc.page.click("#seat-settings > summary");
    await pc.page.dragAndDrop('.seat[data-seat="1"]','.seat[data-seat="3"]');
    await pc.page.click('.seat[data-seat="6"]');
    await pc.page.click("#roster-open");
    await pc.page.fill("#directory-input","Миша\nАнна\nЕгор");
    await pc.page.click("#directory-add button");
    await pc.page.click("#directory-close");
    await pc.page.click("#deck button >> nth=0");
    await pc.page.click("#deck button >> nth=1");
    await pc.page.click("#advance");
    await pc.page.click("#account-open");
    await pc.page.click("#auth-toggle");
    await pc.page.fill("#email",user.email);
    await pc.page.fill("#password","fixture-only");
    await pc.page.click("#auth-submit");
    await pc.page.waitForSelector('#auth-message:has-text("Подтвердите")');
    await pc.page.click("#account-close");
    await pc.login();
    assert.equal(db.get(user.id).hand.street,0);
    await phone.login();
    assert.equal(await phone.page.innerText("#pot-before"),"30");
    assert.equal(db.get(user.id).hand.names[3],"Игрок");
    assert.equal(db.get(user.id).hand.dealer,6);
    await phone.page.click('.street[data-street="-1"]');
    assert.equal(await phone.page.innerText('.seat[data-seat="3"] .seat-name'),"Игрок");
    await phone.page.click("#roster-open");
    assert.equal(await phone.page.locator(".player-row").count(),4);
    await phone.page.fill("#directory-input","Юля");
    await phone.page.click("#directory-add button");
    await phone.page.click("#directory-close");
    await phone.page.click("#swap-mode");
    await phone.page.click('.seat[data-seat="3"]');
    await phone.page.click('.seat[data-seat="4"]');
    await phone.page.click('.street[data-street="0"]');
    await phone.saved();
    await pc.refresh();
    assert.equal(db.get(user.id).hand.names[4],"Игрок");
    assert.deepEqual(db.get(user.id).roster,["Игрок","Миша","Анна","Егор","Юля"]);
    assert.match(await pc.page.locator("#opponents .opponent").nth(3).innerText(),/Игрок/);
    assert.match(await phone.page.innerText("#opponents"),/Игрок/);
    await phone.page.click("#deck button >> nth=2");
    await phone.saved();
    await pc.refresh();
    assert.match(await pc.page.innerText("#flop-slots"),/Q/);
    await phone.page.reload();
    await phone.saved();
    await phone.page.click("#sample");
    await phone.page.click("#advance");
    await phone.page.click("#sample");
    assert.equal(await phone.page.innerText("#pot-before"),"30");
    await phone.saved();
    phone.offline(true);
    await phone.page.fill("#bank","70");
    await pc.page.fill("#bank","100");
    await pc.saved();
    await phone.page.locator('#sync-status:has-text("Нет синхронизации")').waitFor({timeout:18000});
    phone.offline(false);
    await phone.page.reload();
    await phone.page.waitForSelector("#resolve");
    assert.equal(await phone.page.inputValue("#bank"),"70");
    assert.equal(db.get(user.id).hand.bets[0].bank,"100");
    await phone.page.click("#use-server");
    await phone.saved();
    assert.equal(await phone.page.inputValue("#bank"),"100");
    await phone.page.fill("#bank","150");
    await phone.saved();
    await pc.page.fill("#bank","110");
    await pc.page.waitForSelector("#resolve",{timeout:9000});
    await pc.page.click("#use-device");
    await pc.saved();
    await phone.refresh();
    assert.equal(await phone.page.inputValue("#bank"),"110");
    await phone.page.click("#account-open");
    await phone.page.click("#sign-out");
    await phone.page.waitForSelector('#account-label:text-is("Войти")');
    assert.equal(await phone.page.inputValue("#big-blind"),"");
    await phone.login();
    assert.equal(await phone.page.inputValue("#bank"),"110");
    await pc.page.click('.street[data-street="-1"]');
    await pc.page.click("#roster-open");
    assert.equal(await pc.page.locator(".player-row").count(),5);
    await pc.page.click("#directory-close");
    await pc.saved();
    await pc.page.click("#account-open");
    await pc.page.click("#sign-out");
    await pc.page.waitForSelector('#account-label:text-is("Войти")');
    assert.equal(await pc.page.inputValue("#big-blind"),"");
    assert.deepEqual(errors,[]);
    console.log("Account, cross-device, offline recovery, conflict handling and logout checks passed");
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
