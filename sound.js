var modes = {
  nc: { street: 0.1, footsteps: 0.07, voices: 0.06, streetCut: 700, voiceCut: 900 },
  transparency: { street: 1, footsteps: 1.2, voices: 1.1, streetCut: 20, voiceCut: 16000 }
};
modes.adaptive = modes.nc;

var ctx;
var buffers = {};
var channels = {};
var volumeGain, streetGain, footGain, musicGain;
var streetSource, footSource, musicSource;
var talking = [];
var musicVolume = 0.8;
var musicPosition = 0;
var musicStartedAt = 0;

function makeFilter(type, frequency) {
  var filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  return filter;
}

function makeChannel() {
  var gain = ctx.createGain();
  var analyser = ctx.createAnalyser();
  gain.connect(analyser);
  analyser.connect(volumeGain);
  return { input: gain, gain: gain, analyser: analyser, data: new Float32Array(analyser.fftSize) };
}

async function setupSound() {
  ctx = new AudioContext();

  volumeGain = ctx.createGain();
  volumeGain.gain.value = 0.8;
  var compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -10;
  compressor.ratio.value = 4;
  volumeGain.connect(compressor);
  compressor.connect(ctx.destination);

  channels.street = makeChannel();
  channels.footsteps = makeChannel();
  channels.voices = makeChannel();
  channels.music = makeChannel();

  var cut1 = makeFilter('highpass', 20);
  var cut2 = makeFilter('highpass', 20);
  cut1.connect(cut2);
  cut2.connect(channels.street.gain);
  channels.street.input = cut1;
  channels.street.cuts = [cut1, cut2];

  var voiceCut = makeFilter('lowpass', 16000);
  voiceCut.connect(channels.voices.gain);
  channels.voices.input = voiceCut;
  channels.voices.cut = voiceCut;

  streetGain = ctx.createGain();
  streetGain.connect(channels.street.input);
  footGain = ctx.createGain();
  footGain.gain.value = 0;
  footGain.connect(channels.footsteps.input);
  musicGain = ctx.createGain();
  musicGain.connect(channels.music.input);

  for (var name in SOUNDS) {
    var text = atob(SOUNDS[name]);
    var bytes = new Uint8Array(text.length);
    for (var i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    buffers[name] = await ctx.decodeAudioData(bytes.buffer);
  }

  updateSound();
}

function setSoon(param, value) {
  param.setTargetAtTime(value, ctx.currentTime, 0.25);
}

function rampTo(param, value, seconds) {
  var now = ctx.currentTime;
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(value, now + seconds);
}

function updateSound() {
  if (!ctx) return;
  var m = modes[state.mode];
  var street = m.street;
  var voices = m.voices;
  var voiceCut = m.voiceCut;
  var music = 1;

  if (state.music) {
    if (state.mode == 'transparency') {
      street = street * 0.7;
    } else {
      street = street * 0.55;
      voices = voices * 0.35;
    }
  }
  if (state.mode == 'adaptive' && talking.length > 0) {
    voices = 1.1;
    voiceCut = 16000;
    music = 0.25;
  }

  setSoon(channels.street.cuts[0].frequency, m.streetCut);
  setSoon(channels.street.cuts[1].frequency, m.streetCut);
  setSoon(channels.street.gain.gain, street);
  setSoon(channels.footsteps.gain.gain, m.footsteps);
  setSoon(channels.voices.gain.gain, voices);
  setSoon(channels.voices.cut.frequency, voiceCut);
  setSoon(channels.music.gain.gain, music);
}

function playLoop(name, target) {
  var source = ctx.createBufferSource();
  source.buffer = buffers[name];
  source.loop = true;
  source.connect(target);
  source.start();
  return source;
}

function startStreet() {
  streetGain.gain.setValueAtTime(0, ctx.currentTime);
  rampTo(streetGain.gain, 1.8, 3);
  streetSource = playLoop('street', streetGain);
}

function walkTo(level, seconds) {
  if (!footSource) footSource = playLoop('footsteps', footGain);
  rampTo(footGain.gain, level * 5, seconds);
}

function walkAway() {
  walkTo(0.7, 0.4);
  footGain.gain.linearRampToValueAtTime(0, ctx.currentTime + 3.9);
}

function stopFootsteps() {
  if (footSource) footSource.stop();
  footSource = null;
  footGain.gain.cancelScheduledValues(ctx.currentTime);
  footGain.gain.value = 0;
}

function playMusic() {
  musicGain.gain.setValueAtTime(0, ctx.currentTime);
  rampTo(musicGain.gain, 0.56 * musicVolume, 0.8);
  musicSource = ctx.createBufferSource();
  musicSource.buffer = buffers.music;
  musicSource.loop = true;
  musicSource.connect(musicGain);
  musicSource.start(0, musicPosition);
  musicStartedAt = ctx.currentTime;
}

function stopMusic() {
  var source = musicSource;
  musicSource = null;
  musicPosition = (musicPosition + ctx.currentTime - musicStartedAt) % buffers.music.duration;
  rampTo(musicGain.gain, 0, 0.4);
  setTimeout(function () { source.stop(); }, 500);
}

function setMusicVolume(volume) {
  musicVolume = volume;
  if (musicSource) rampTo(musicGain.gain, 0.56 * musicVolume, 0.05);
}

function speak(name) {
  return new Promise(function (resolve) {
    var source = ctx.createBufferSource();
    source.buffer = buffers[name];
    source.connect(channels.voices.input);
    source.onended = function () {
      talking = talking.filter(function (s) { return s != source; });
      updateSound();
      resolve();
    };
    talking.push(source);
    updateSound();
    source.start();
  });
}

function stopAllSound() {
  if (streetSource) streetSource.stop();
  if (musicSource) musicSource.stop();
  streetSource = null;
  musicSource = null;
  musicPosition = 0;
  stopFootsteps();
  talking.forEach(function (source) { source.stop(); });
  talking = [];
}

function getLevel(name) {
  var channel = channels[name];
  channel.analyser.getFloatTimeDomainData(channel.data);
  var sum = 0;
  for (var i = 0; i < channel.data.length; i++) sum += channel.data[i] * channel.data[i];
  return Math.sqrt(sum / channel.data.length);
}
