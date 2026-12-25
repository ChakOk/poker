const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Test the same pure functions shipped in the standalone HTML file.
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const source = html.split('<script>')[1].split('const $ =')[0];
const {deck, seatRole, freshBets, calculateMoney, calculateEquity, analyzeCards, handStrength, parseAmount} =
  new Function(source + 'return {deck, seatRole, freshBets, calculateMoney, calculateEquity, analyzeCards, handStrength, parseAmount}')();
const table = {size:3, dealer:0, me:0, big:1000, small:500};
const deal = s => s.split(' ').map(id => deck.find(card => card.id === id));
const close = (x,y) => assert.ok(Math.abs(x-y)<1e-8, x + ' vs ' + y);

test('Dealer, small blind and big blind rotate around fixed seats, including heads-up', () => {
  for (let size=2; size<=10; size++) {
    for(let d=0; d<size; d++) {
      const roles = Array.from({length:size}, (_,i)=>seatRole(i,d,size).code);
      assert.equal(new Set(roles).size, size);
      assert.equal(roles[d], size===2?'BTN/SB':'BTN');
      if(size>2) assert.equal(roles[(d+1)%size], 'SB');
      assert.equal(roles[(d+(size===2?1:2))%size], 'BB');
      for (let me=0; me<size; me++) {
        const m = calculateMoney(freshBets(),-1,{...table,size,dealer:d,me});
        assert.equal(m.before,1500);
        assert.equal(m.autoCall,1000-m.hero);
        assert.equal(m.limpers,0);
      }
    }
  }
});

test('Full contributions replace forced blinds, folds leave chips, corrections propagate', () => {
  const b = freshBets();
  b[-1].opponents = {2:'35'};
  b[-1].folded[1] = true;
  const flop = () => calculateMoney(b,0,table);
  assert.deepEqual(flop().live,[2]);
  assert.equal(flop().before,4000);
  b[-1].paid = 3500;
  assert.equal(flop().before,7500);
  b[0].opponents[2]='12';
  b[0].opponents[1]='99';
  assert.equal(flop().before,8700);
  b[0].bank='0';
  assert.equal(flop().before,1200);
  b[0].bank='';
  b[-1].opponents[2]='50';
  assert.equal(flop().before,6700);
});

test('Review, explicit call and stack carry, no double posting', () => {
  const b = freshBets();
  Object.assign(b[0],{bank:'100',hero:'20',opponents:{1:'60'},stack:'300'});
  const flop = calculateMoney(b,0,table);
  close(flop.standard,100*40/220);
  assert.equal(flop.nextBank,18000);
  assert.equal(flop.nextStack,30000);
  b[0].paid=flop.call;
  b[1].hero='30';
  for(let i=0;i<2;i++){
    const turn=calculateMoney(b,1,table);
    assert.equal(turn.bank,22000);
    assert.equal(turn.stack,23000);
    assert.equal(turn.call,0);
    assert.equal(calculateMoney(b,2,table).before,25000);
  }
  b[1].hero='261';
  assert.ok(calculateMoney(b,1,table).error);
});

test('Short all-in requires the eligible pot and closes later action', () => {
  const b=freshBets();
  Object.assign(b[0],{bank:'100',opponents:{1:'80'},stack:'20'});
  assert.equal(calculateMoney(b,0,table).standard,null);
  Object.assign(b[0],{eligible:'120',paid:2000});
  close(calculateMoney(b,0,table).standard,100/7);
  const t=calculateMoney(b,1,table);
  assert.equal(t.locked,true);
  assert.equal(t.bank,14000);
  assert.equal(t.stack,0);
  b[0].eligible='181';
  assert.ok(calculateMoney(b,0,table).error);
  assert.equal(parseAmount('0,05'),5);
  assert.equal(parseAmount('-1'),null);
});

test('Exact draw probabilities on flop and turn', () => {
  const cards=deal('A♥ J♥ Q♥ 7♥ 2♣');
  const flush = analyzeCards(cards,0).targets.find(t=>t.goal===5);
  assert.equal(flush.outs.length,9);
  close(flush.finalOdds,100*(1-38*37/(47*46)));
  const turn=analyzeCards([...cards,...deal('3♠')],1);
  close(turn.targets.find(t=>t.goal===5).finalOdds,900/46);
});

test('Wheel, best full house, river nuts and shared board', () => {
  const value = s => handStrength(deal(s));
  assert.ok(value('A♣ 2♣ 3♦ 4♥ 5♠')<value('2♦ 3♣ 4♠ 5♥ 6♥'));
  assert.equal(value('A♣ A♠ A♥ K♣ K♥ K♠ 3♣'),value('A♣ A♠ A♥ K♣ K♥'));
  const board=deal('2♣ 3♦ A♥ K♥ Q♥ J♥ 10♥');
  close(calculateEquity(board,'random',1,0).percent,50);
  close(calculateEquity(board,'random',3,0).percent,25);
  close(calculateEquity(deal('A♥ K♥ 2♣ 3♦ Q♥ J♥ 10♥'),'random',1,0).percent,100);
});

test('Turn heads-up enumerates all river cards including ties', () => {
  const turn=calculateEquity(deal('A♠ A♥ 2♣ 2♦ 2♠ 2♥'),'random',1,0);
  assert.equal(turn.exact,true);
  // Only aces can tie us. A remaining ace in either rival card or on the board splits.
  close(turn.percent,50+50*(44/46)*(43/45)*(42/44));
});
