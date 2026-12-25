// Run from the repository root with Node and Playwright installed.
const {chromium} = require("playwright");
const {pathToFileURL} = require("node:url");
const path = require("node:path");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({viewport:{width:1250,height:950},hasTouch:true});
    const errors = [];
    p.on("pageerror", e => errors.push(e.message));
    p.setDefaultTimeout(4500);
    await p.goto(pathToFileURL(path.resolve("index.html")).href);
    const seat = i => p.locator('.seat[data-seat="' + i + '"]');
    const order = () => p.locator(".seat-name").allTextContents();
    const mine = () => p.locator('.seat[data-mine="true"] .seat-name').innerText();
    const dealer = () => p.locator('.seat:has(.dealer-chip) .seat-name').innerText();
    const screenshot = async name => {
      if (process.env.POKER_PREVIEWS) await p.locator(".table").screenshot({
        path:path.join(process.env.POKER_PREVIEWS,name+".png")
      });
    };
    await p.selectOption("#table-size","4");
    await p.fill("#big-blind","20");
    await p.click("#seat-settings > summary");
    const names = ["Илья","Аня","Максим","Кирилл","Даша","Олег"];
    await p.getByLabel("Имя игрока 1",{exact:true}).evaluate((input,list) => {
      const clipboardData=new DataTransfer();
      clipboardData.setData("text/plain", list.join("\n"));
      input.dispatchEvent(new ClipboardEvent("paste",{clipboardData,bubbles:true,cancelable:true}));
    },names);
    assert.deepEqual(await order(),names);
    await p.check('#seat-names input[type=radio] >> nth=1');
    await p.click("#names-done");
    await seat(4).click();
    await screenshot("seating-desktop");
    await p.fill('#opponents input[data-seat="2"]',"45");
    await p.getByLabel("Максим в раздаче").uncheck();
    await seat(1).dragTo(seat(4));
    assert.deepEqual(await order(),["Илья","Даша","Максим","Кирилл","Аня","Олег"]);
    assert.equal(await mine(),"Аня");
    assert.equal(await dealer(),"Даша");
    assert.equal(await seat(2).getAttribute("data-position"),"SB");
    assert.equal(await seat(3).getAttribute("data-position"),"BB");
    await p.click("#undo-seats");
    assert.deepEqual(await order(),names);
    await p.setViewportSize({width:375,height:820});
    await p.locator("#positions").scrollIntoViewIfNeeded();
    await screenshot("seating-phone");
    await p.tap("#swap-mode");
    await seat(2).tap();
    await seat(3).tap();
    assert.equal(await p.inputValue('#opponents input[data-seat="3"]'),"45");
    assert.equal(await p.getByLabel("Максим в раздаче").isChecked(),false);
    assert.equal(await dealer(),"Даша");
    await p.reload();
    assert.deepEqual(await order(),["Илья","Аня","Кирилл","Максим","Даша","Олег"]);
    assert.equal(await mine(),"Аня");
    await p.tap("#reset");
    assert.equal(await dealer(),"Олег");
    await p.locator("#positions").scrollIntoViewIfNeeded();
    const touch = await p.context().newCDPSession(p);
    const point = async i => {
      const b = await seat(i).boundingBox();
      return {x:b.x+b.width/2,y:b.y+b.height/2};
    };
    const swipe = (type,pt) => touch.send("Input.dispatchTouchEvent",{type,touchPoints:pt?[pt]:[]});
    await swipe("touchStart",await point(1));
    await swipe("touchMove",await point(4));
    await swipe("touchEnd");
    await p.locator('.seat[data-seat="4"][data-mine="true"]').waitFor();
    assert.equal(await mine(),"Аня");
    assert.equal(await dealer(),"Олег");
    await seat(0).tap();
    assert.equal(await dealer(),"Илья");
    await p.tap("#seat-settings > summary");
    await p.getByLabel("Имя игрока 1",{exact:true}).press("Enter");
    assert.equal(await p.getByLabel("Имя игрока 2",{exact:true}).evaluate(e=>e===document.activeElement),true);
    await p.setViewportSize({width:320,height:750});
    await p.selectOption("#table-size","10");
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),320);
    await screenshot("seating-list");
    assert.deepEqual(errors,[]);
    console.log("Player list, paste, swap, drag, undo, mobile touch, blinds, persistence and dealer rotation passed");
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
