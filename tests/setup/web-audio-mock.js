/**
 * Hand-written Web Audio API mock for jsdom-based tests.
 *
 * jsdom does not implement the Web Audio API. This module provides a minimal
 * but faithful stand-in that:
 *   - implements the node factory methods the engine uses (oscillator, gain,
 *     stereo panner, channel merger/splitter, buffer source, analyser, buffer,
 *     and async decodeAudioData),
 *   - models context lifecycle state (suspended/running/closed) with
 *     resume()/suspend()/close(),
 *   - models AudioParam with value + the scheduling methods the engine calls
 *     (setValueAtTime / setTargetAtTime / linearRampToValueAtTime /
 *     cancelScheduledValues), recording every scheduled event, and
 *   - RECORDS the connection graph on connect()/disconnect() so tests can assert
 *     routing (this is what the Phase 1 channel-isolation test depends on).
 *
 * It is a behavioural stub, not a signal-processing engine: it does not produce
 * audio. Assertions should target graph topology, parameter scheduling, and
 * lifecycle, never rendered samples. These tests run in jsdom and are not a
 * substitute for real-device verification.
 */

let NODE_ID = 0;

function nextId(kind) {
  NODE_ID += 1;
  return `${kind}#${NODE_ID}`;
}

/** Records scheduled automation events; `value` reflects the latest set value. */
class MockAudioParam {
  constructor(value = 0) {
    this.value = value;
    this.defaultValue = value;
    this.events = [];
  }

  setValueAtTime(value, startTime) {
    this.value = value;
    this.events.push({ type: 'setValueAtTime', value, startTime });
    return this;
  }

  setTargetAtTime(target, startTime, timeConstant) {
    this.value = target;
    this.events.push({ type: 'setTargetAtTime', target, startTime, timeConstant });
    return this;
  }

  linearRampToValueAtTime(value, endTime) {
    this.value = value;
    this.events.push({ type: 'linearRampToValueAtTime', value, endTime });
    return this;
  }

  exponentialRampToValueAtTime(value, endTime) {
    this.value = value;
    this.events.push({ type: 'exponentialRampToValueAtTime', value, endTime });
    return this;
  }

  cancelScheduledValues(startTime) {
    this.events.push({ type: 'cancelScheduledValues', startTime });
    this.events = this.events.filter(
      (e) => e.type === 'cancelScheduledValues' || (e.startTime ?? e.endTime ?? 0) < startTime,
    );
    return this;
  }
}

/**
 * Base for every node. Holds the recorded outgoing/incoming connections so a
 * test can walk the graph. connect() returns the destination to support the
 * fluent `a.connect(b).connect(c)` chaining the original prototype uses.
 */
class MockAudioNode {
  constructor(context, kind, { numberOfInputs = 1, numberOfOutputs = 1 } = {}) {
    this.context = context;
    this.kind = kind;
    this.id = nextId(kind);
    this.numberOfInputs = numberOfInputs;
    this.numberOfOutputs = numberOfOutputs;
    this.channelCount = 2;
    // Outgoing edges: { destination, output, input }.
    this.connections = [];
    // Incoming edges (populated on the destination when connect() runs).
    this.inputs = [];
  }

  connect(destination, output = 0, input = 0) {
    if (destination instanceof MockAudioParam) {
      this.connections.push({ destination, output, input, param: true });
      return undefined;
    }
    const edge = { destination, output, input };
    this.connections.push(edge);
    if (destination instanceof MockAudioNode) {
      destination.inputs.push({ source: this, output, input });
    }
    // Return the destination to allow .connect(a).connect(b) chaining.
    return destination;
  }

  disconnect(destination, output, input) {
    if (destination === undefined) {
      // Remove all outgoing edges and clear ourselves from downstream inputs.
      for (const edge of this.connections) {
        if (edge.destination instanceof MockAudioNode) {
          edge.destination.inputs = edge.destination.inputs.filter((i) => i.source !== this);
        }
      }
      this.connections = [];
      return;
    }
    this.connections = this.connections.filter((edge) => {
      const match =
        edge.destination === destination &&
        (output === undefined || edge.output === output) &&
        (input === undefined || edge.input === input);
      if (match && edge.destination instanceof MockAudioNode) {
        edge.destination.inputs = edge.destination.inputs.filter((i) => i.source !== this);
      }
      return !match;
    });
  }
}

class MockAudioDestinationNode extends MockAudioNode {
  constructor(context) {
    super(context, 'destination', { numberOfInputs: 1, numberOfOutputs: 0 });
    this.maxChannelCount = 2;
  }
}

class MockOscillatorNode extends MockAudioNode {
  constructor(context) {
    super(context, 'oscillator', { numberOfInputs: 0, numberOfOutputs: 1 });
    this.type = 'sine';
    this.frequency = new MockAudioParam(440);
    this.detune = new MockAudioParam(0);
    this.started = false;
    this.stopped = false;
    this.onended = null;
  }

  start(when = 0) {
    this.started = true;
    this.startTime = when;
  }

  stop(when = 0) {
    this.stopped = true;
    this.stopTime = when;
    if (typeof this.onended === 'function') this.onended();
  }

  setPeriodicWave() {}
}

class MockGainNode extends MockAudioNode {
  constructor(context) {
    super(context, 'gain');
    this.gain = new MockAudioParam(1);
  }
}

class MockStereoPannerNode extends MockAudioNode {
  constructor(context) {
    super(context, 'stereoPanner');
    this.pan = new MockAudioParam(0);
  }
}

class MockChannelMergerNode extends MockAudioNode {
  constructor(context, numberOfInputs = 6) {
    super(context, 'channelMerger', { numberOfInputs, numberOfOutputs: 1 });
  }
}

class MockChannelSplitterNode extends MockAudioNode {
  constructor(context, numberOfOutputs = 6) {
    super(context, 'channelSplitter', { numberOfInputs: 1, numberOfOutputs });
  }
}

class MockAudioBuffer {
  constructor(numberOfChannels, length, sampleRate) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this._channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  getChannelData(channel) {
    return this._channels[channel];
  }
}

class MockAudioBufferSourceNode extends MockAudioNode {
  constructor(context) {
    super(context, 'bufferSource', { numberOfInputs: 0, numberOfOutputs: 1 });
    this.buffer = null;
    this.loop = false;
    this.loopStart = 0;
    this.loopEnd = 0;
    this.playbackRate = new MockAudioParam(1);
    this.detune = new MockAudioParam(0);
    this.started = false;
    this.stopped = false;
    this.onended = null;
  }

  start(when = 0) {
    this.started = true;
    this.startTime = when;
  }

  stop(when = 0) {
    this.stopped = true;
    this.stopTime = when;
    if (typeof this.onended === 'function') this.onended();
  }
}

class MockDynamicsCompressorNode extends MockAudioNode {
  constructor(context) {
    super(context, 'dynamicsCompressor');
    this.threshold = new MockAudioParam(-24);
    this.knee = new MockAudioParam(30);
    this.ratio = new MockAudioParam(12);
    this.attack = new MockAudioParam(0.003);
    this.release = new MockAudioParam(0.25);
    this.reduction = 0;
  }
}

class MockAnalyserNode extends MockAudioNode {
  constructor(context) {
    super(context, 'analyser');
    this.fftSize = 2048;
    this.frequencyBinCount = this.fftSize / 2;
    this.minDecibels = -100;
    this.maxDecibels = -30;
    this.smoothingTimeConstant = 0.8;
  }

  getByteFrequencyData(array) {
    array.fill(0);
  }

  getByteTimeDomainData(array) {
    array.fill(128);
  }

  getFloatFrequencyData(array) {
    array.fill(-100);
  }

  getFloatTimeDomainData(array) {
    array.fill(0);
  }
}

class MockBaseAudioContext {
  constructor({ sampleRate = 44100 } = {}) {
    this.sampleRate = sampleRate;
    this.currentTime = 0;
    this.state = 'suspended';
    this.destination = new MockAudioDestinationNode(this);
    // Every node created by this context, in creation order (handy for tests).
    this.createdNodes = [];
  }

  _track(node) {
    this.createdNodes.push(node);
    return node;
  }

  createOscillator() {
    return this._track(new MockOscillatorNode(this));
  }

  createGain() {
    return this._track(new MockGainNode(this));
  }

  createStereoPanner() {
    return this._track(new MockStereoPannerNode(this));
  }

  createChannelMerger(numberOfInputs = 6) {
    return this._track(new MockChannelMergerNode(this, numberOfInputs));
  }

  createChannelSplitter(numberOfOutputs = 6) {
    return this._track(new MockChannelSplitterNode(this, numberOfOutputs));
  }

  createBufferSource() {
    return this._track(new MockAudioBufferSourceNode(this));
  }

  createAnalyser() {
    return this._track(new MockAnalyserNode(this));
  }

  createDynamicsCompressor() {
    return this._track(new MockDynamicsCompressorNode(this));
  }

  createBuffer(numberOfChannels, length, sampleRate = this.sampleRate) {
    return new MockAudioBuffer(numberOfChannels, length, sampleRate);
  }

  decodeAudioData(arrayBuffer, successCallback, errorCallback) {
    // Resolve a stub stereo buffer. Honours both the promise and callback forms.
    const buffer = new MockAudioBuffer(2, this.sampleRate, this.sampleRate);
    const promise = Promise.resolve(buffer);
    if (typeof successCallback === 'function') {
      promise.then(successCallback, errorCallback);
    }
    return promise;
  }
}

export class MockAudioContext extends MockBaseAudioContext {
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }

  suspend() {
    this.state = 'suspended';
    return Promise.resolve();
  }

  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
}

/** OfflineAudioContext stand-in; starts in 'suspended' and renders on demand. */
export class MockOfflineAudioContext extends MockBaseAudioContext {
  constructor(numberOfChannels = 2, length = 44100, sampleRate = 44100) {
    super({ sampleRate });
    this.numberOfChannels = numberOfChannels;
    this.length = length;
  }

  startRendering() {
    this.state = 'closed';
    return Promise.resolve(new MockAudioBuffer(this.numberOfChannels, this.length, this.sampleRate));
  }
}

/**
 * Install the mock onto a global object (defaults to the ambient global).
 * Returns a restore() to undo the patch so suites can clean up.
 */
export function installWebAudioMock(target = globalThis) {
  const saved = {
    AudioContext: target.AudioContext,
    webkitAudioContext: target.webkitAudioContext,
    OfflineAudioContext: target.OfflineAudioContext,
    hadAudioContext: 'AudioContext' in target,
    hadWebkit: 'webkitAudioContext' in target,
    hadOffline: 'OfflineAudioContext' in target,
  };
  target.AudioContext = MockAudioContext;
  target.webkitAudioContext = MockAudioContext;
  target.OfflineAudioContext = MockOfflineAudioContext;
  return function restore() {
    if (saved.hadAudioContext) target.AudioContext = saved.AudioContext;
    else delete target.AudioContext;
    if (saved.hadWebkit) target.webkitAudioContext = saved.webkitAudioContext;
    else delete target.webkitAudioContext;
    if (saved.hadOffline) target.OfflineAudioContext = saved.OfflineAudioContext;
    else delete target.OfflineAudioContext;
  };
}

/**
 * Walk the recorded graph from a node and collect reachable destination edges.
 * Lets channel-isolation tests assert, e.g., that oL reaches merger input 0.
 */
export function traceConnections(node, visited = new Set()) {
  const edges = [];
  if (!node || visited.has(node)) return edges;
  visited.add(node);
  for (const edge of node.connections || []) {
    edges.push({
      from: node.kind,
      to: edge.destination?.kind ?? 'param',
      output: edge.output,
      input: edge.input,
      param: Boolean(edge.param),
    });
    if (edge.destination instanceof MockAudioNode) {
      edges.push(...traceConnections(edge.destination, visited));
    }
  }
  return edges;
}

export {
  MockAudioParam,
  MockAudioNode,
  MockOscillatorNode,
  MockGainNode,
  MockStereoPannerNode,
  MockChannelMergerNode,
  MockChannelSplitterNode,
  MockAudioBuffer,
  MockAudioBufferSourceNode,
  MockAnalyserNode,
  MockDynamicsCompressorNode,
  MockBaseAudioContext,
};
