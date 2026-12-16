var lines = {
  s1_number: 'Hey, gorgeous, can I get your number?',
  s1_sorry: 'Sorry to bother you, but can I get your number?',
  s1_friendly: "Relax, I'm just being friendly.",
  s1_question: "Come on, it's just a question.",
  s1_hear: 'Oh, so you can hear me.',
  s1_cant_hear: "Ah, can't hear me. Never mind.",
  s2_smile: "You'd look nicer if you smiled."
};

var modeNotes = {
  nc: 'Blocks out most outside sound.',
  transparency: 'Lets outside sound in.',
  adaptive: 'Adjusts noise control to your surroundings.'
};

function $(selector) {
  return document.querySelector(selector);
}

var modeButtons = { nc: $('#mode-nc'), transparency: $('#mode-tr'), adaptive: $('#mode-ad') };
var screenButtons = { off: $('#scr-off'), dnd: $('#scr-dnd'), playing: $('#scr-np') };
var captions = $('#captions');
var meters = [];
document.querySelectorAll('.meter').forEach(function (meter) {
  meters.push({ name: meter.dataset.ch, fill: meter.querySelector('.m-track i'), number: meter.querySelector('.m-val'), value: 0 });
});

function freshState() {
  return {
    mode: 'transparency',
    screen: 'off',
    dnd: 1,
    music: false,
    screenBeforeMusic: 'off',
    busy: false,
    waiting: false,
    speaking: false,
    asking: false,
    line: null,
    saidNo: false,
    hintShown: false,
    choice: null,
    onChoice: null
  };
}
var state = freshState();

var run = 0;

function sleep(ms) {
  var myRun = run;
  return new Promise(function (resolve, reject) {
    setTimeout(function () {
      if (myRun == run) resolve();
      else reject('stopped');
    }, ms);
  });
}

function ignoreStopped(error) {
  if (error != 'stopped') console.error(error);
}

function render() {
  for (var m in modeButtons) modeButtons[m].setAttribute('aria-pressed', m == state.mode);
  for (var s in screenButtons) screenButtons[s].setAttribute('aria-pressed', s == state.screen);
  $('#dnd-dots').innerHTML =
    '<i class="' + (state.screen == 'dnd' ? 'on' : '') + '"></i>' +
    '<i class="' + (state.screen == 'dnd' && state.dnd == 2 ? 'on' : '') + '"></i>';
  $('#mode-note').textContent = modeNotes[state.mode];
  updateLineCaption();

  $('#btn-play').setAttribute('aria-pressed', state.music);
  $('#play-state').textContent = state.music ? 'Playing' : 'Paused';

  $('#sit-1').disabled = state.busy;
  $('#sit-2').disabled = state.busy;
  if (state.waiting) $('#sit-idle').textContent = 'He is waiting for an answer →';
  else if (state.busy) $('#sit-idle').textContent = 'In progress…';
  else $('#sit-idle').textContent = 'Choose a situation to start it. You can still change any setting while it plays out.';

  $('#respond').hidden = !state.waiting;
  $('#res-no').disabled = !state.waiting || state.speaking;
  $('#res-silent').disabled = !state.waiting || state.speaking;

  var screen = $('#screen');
  var changed = screen.dataset.shows != state.screen;
  screen.dataset.shows = state.screen;
  if (state.screen == 'dnd') {
    screen.className = 'screen dnd' + state.dnd;
    if (changed) screen.innerHTML = '<div class="dnd-text">DO NOT<br>DISTURB</div>';
    $('#screen-status').textContent = 'Outer screen · Do Not Disturb · Brightness ' + state.dnd;
  } else if (state.screen == 'playing') {
    screen.className = 'screen playing';
    if (changed) screen.innerHTML = '<div class="np"><span>▶</span><span>Now Playing</span><span class="eq"><i></i><i></i><i></i><i></i></span></div>';
    $('#screen-status').textContent = 'Outer screen · ▶ Now Playing';
  } else {
    screen.className = 'screen off';
    screen.innerHTML = '';
    $('#screen-status').textContent = 'Outer screen · Off';
  }
}

function setMode(mode) {
  state.mode = mode;
  updateSound();
  render();
}

function setScreen(screen, auto) {
  var oldScreen = state.screen;
  var oldDnd = state.dnd;
  if (screen == 'dnd' && oldScreen == 'dnd') state.dnd = state.dnd == 1 ? 2 : 1;
  state.screen = screen;
  render();

  if (screen == oldScreen && state.dnd == oldDnd) return;
  state.choice = null;
  if (auto) return;
  if (screen == 'playing') choose('np');
  if (screen == 'dnd' && (oldScreen != 'dnd' || state.dnd > oldDnd)) choose('brighter');
}

function toggleMusic() {
  if (state.music) {
    state.music = false;
    stopMusic();
    if (state.screen == 'playing') setScreen(state.screenBeforeMusic, true);
  } else {
    state.music = true;
    state.screenBeforeMusic = state.screen;
    playMusic();
    if (state.screen != 'playing') setScreen('playing');
  }
  updateSound();
  render();
}

function addCaption(kind, text, who) {
  var item = document.createElement('li');
  item.className = 'cap ' + kind;
  if (who) {
    var label = document.createElement('span');
    label.className = 'who';
    label.textContent = who;
    item.appendChild(label);
  }
  item.appendChild(document.createTextNode(kind == 'sound' ? '[' + text + ']' : text));
  captions.appendChild(item);
  while (captions.children.length > 7) captions.firstChild.remove();
  return item;
}

function updateLineCaption() {
  if (!state.line) return;
  var masked = state.mode == 'nc' && state.music;
  state.line.item.className = masked ? 'cap speech masked' : 'cap speech';
  state.line.item.lastChild.textContent = masked ? '(he is saying something)' : lines[state.line.name];
}

async function say(name) {
  var myRun = run;
  state.line = { item: addCaption('speech', '', 'Passer-by'), name: name };
  state.speaking = true;
  render();
  await speak(name);
  if (myRun != run) throw 'stopped';
  state.line = null;
  state.speaking = false;
  render();
}

function choose(kind) {
  if (!state.waiting && !state.asking) return;
  if (state.onChoice) state.onChoice(kind);
  else state.choice = kind;
}

function waitForChoice() {
  if (state.choice) {
    var kind = state.choice;
    state.choice = null;
    return Promise.resolve(kind);
  }
  return new Promise(function (resolve) {
    state.onChoice = function (kind) {
      state.onChoice = null;
      resolve(kind);
    };
  });
}

async function leave() {
  state.waiting = false;
  render();
  addCaption('sound', 'He walks away');
  walkAway();
  await sleep(4000);
  stopFootsteps();
  state.busy = false;
  render();
}

async function askForNumber() {
  state.busy = true;
  render();
  addCaption('sound', 'Someone walks up to you');
  walkTo(0.8, 3);
  await sleep(3000);
  walkTo(0, 0.4);
  await sleep(300);

  var opener = 's1_number';
  if (state.screen == 'dnd' && state.dnd == 2) {
    opener = 's1_sorry';
    addCaption('sound', 'He glances at the screen, hesitates longer');
    await sleep(3800);
  } else if (state.screen == 'dnd') {
    opener = 's1_sorry';
    addCaption('sound', 'He glances at the screen, hesitates');
    await sleep(1800);
  } else if (state.screen == 'playing') {
    addCaption('sound', 'He glances at the screen');
    await sleep(1100);
  }
  state.choice = null;
  state.asking = true;
  await say(opener);

  state.asking = false;
  state.waiting = true;
  state.saidNo = false;
  $('#respond-hint').hidden = state.hintShown;
  state.hintShown = true;
  var card = $('#scr-card');
  card.classList.remove('flash');
  void card.offsetWidth;
  card.classList.add('flash');
  render();

  while (true) {
    var kind = await waitForChoice();
    var pretending = state.screen == 'playing' && !state.saidNo;

    if (kind == 'no' && !state.saidNo) {
      state.speaking = true;
      render();
      addCaption('self', 'No, thanks.', 'You');
      await sleep(1300);
      await say(pretending ? 's1_hear' : 's1_friendly');
      state.saidNo = true;
      continue;
    }

    state.waiting = false;
    render();

    if (kind == 'no') {
      addCaption('self', 'I said no.', 'You');
      await sleep(1400);
      addCaption('sound', 'He mutters something');
      await sleep(600);
    } else if (kind == 'silent') {
      addCaption('sound', "You don't respond");
      await sleep(1600);
      if (pretending) {
        await say('s1_cant_hear');
      } else if (state.screen == 'dnd' || state.saidNo) {
        await say('s1_question');
      } else {
        addCaption('sound', "He isn't sure you heard");
        await sleep(900);
        await say(opener);
      }
    } else if (kind == 'brighter') {
      await sleep(1200);
      await say('s1_question');
    } else if (kind == 'np') {
      await sleep(1200);
      await say(state.saidNo ? 's1_question' : 's1_cant_hear');
    }
    return leave();
  }
}

async function commentOnLooks() {
  state.busy = true;
  render();
  addCaption('sound', 'Someone walks toward you');
  walkTo(0.7, 3);
  await sleep(3200);

  if (state.screen == 'playing') {
    addCaption('sound', 'He glances at you and says nothing');
    await sleep(1500);
  } else if (state.screen == 'dnd') {
    addCaption('sound', 'He glances at the screen');
    await sleep(1300);
    await say('s2_smile');
  } else {
    await say('s2_smile');
    addCaption('sound', 'He slows down, looking at you');
    walkTo(0, 1.5);
    await sleep(3000);
  }
  return leave();
}

function updateMeters() {
  meters.forEach(function (meter) {
    var level = ctx ? getLevel(meter.name) : 0;
    var db = level > 0.000001 ? 20 * Math.log10(level) : -120;
    var target = Math.min(1, Math.max(0, (db + 62) / 56));
    if (target > meter.value) meter.value += (target - meter.value) * 0.5;
    else meter.value += (target - meter.value) * 0.05;
    if (meter.value < 0.004) meter.value = 0;
    meter.fill.style.transform = 'scaleX(' + meter.value + ')';
    meter.number.textContent = Math.round(meter.value * 100);
  });
  requestAnimationFrame(updateMeters);
}

function beginStreet() {
  startStreet();
  addCaption('sound', 'Street noise');
  render();
}

function showPage(page) {
  $('#intro').hidden = page != 'intro';
  $('#end').hidden = page != 'end';
  $('header').inert = page != '';
  $('main').inert = page != '';
  $('#intro').scrollTop = 0;
  if (page == 'intro') $('#btn-start').focus({ preventScroll: true });
  if (page == 'end') $('#btn-again').focus({ preventScroll: true });
}

async function start() {
  if (ctx) {
    showPage('');
    return;
  }
  $('#btn-start').disabled = true;
  $('#btn-start').textContent = 'Loading…';
  await setupSound();
  $('#btn-start').disabled = false;
  $('#btn-start').textContent = 'Continue';
  showPage('');
  beginStreet();
}

function end() {
  run++;
  stopAllSound();
  state = freshState();
  updateSound();
  render();
  captions.innerHTML = '';
  showPage('end');
}

function startAgain() {
  showPage('');
  beginStreet();
}

$('#btn-start').onclick = start;
$('#btn-about').onclick = function () { showPage('intro'); };
$('#btn-end').onclick = end;
$('#btn-again').onclick = startAgain;
$('#btn-play').onclick = toggleMusic;
$('#volume').oninput = function () {
  setMusicVolume(this.value);
};
$('#sit-1').onclick = function () { askForNumber().catch(ignoreStopped); };
$('#sit-2').onclick = function () { commentOnLooks().catch(ignoreStopped); };
$('#res-no').onclick = function () { choose('no'); };
$('#res-silent').onclick = function () { choose('silent'); };
for (var m in modeButtons) modeButtons[m].onclick = setMode.bind(null, m);
for (var s in screenButtons) screenButtons[s].onclick = setScreen.bind(null, s, false);

setMusicVolume($('#volume').value);
render();
showPage('intro');
requestAnimationFrame(updateMeters);
