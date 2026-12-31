// Playwright-only instrumentation. Keep the extra clock reads and Three internals out of the game.
export function passRecorder(renderer, camera, materials, frames = []) {
  const render = renderer._renderScene;
  const counters = renderer.info.render;
  const queue = renderer.backend.device.queue;
  const submit = queue.submit.bind(queue);
  let frame, parent, lights, firstSubmit, rtt, bloom, car;

  function name(scene, eye) {
    if (eye === camera) return 'Main camera';
    if (scene.isQuadMesh) {
      if (scene.name === 'RTT') return ['Scene composite', 'Speed blur', 'Sun mask', 'Sun rays'][rtt++] ?? 'RTT';
      if (scene.name.startsWith('Bloom')) return bloom++ < 12 ? 'Bloom' : 'Lamp bloom';
      return scene.name || scene.material.name || 'Fullscreen';
    }
    const cascade = lights?.findIndex((light) => light.shadow.camera === eye) ?? -1;
    if (cascade >= 0) return 'Shadow ' + cascade;
    if (eye.parent?.isCubeCamera || eye.parent?.type === 'CubeCamera') return 'Car reflection';
    return 'Other camera (fov ' + eye.fov + ')';
  }

  // The main camera can trigger shadows and fullscreen effects can trigger other passes.
  // Subtract immediate children once to avoid charging their entire subtree twice.
  renderer._renderScene = function (scene, eye, ...args) {
    if (!frame) return render.call(this, scene, eye, ...args);
    const outer = parent;
    const children = parent = { ms: 0, calls: 0, triangles: 0 };
    const calls = counters.drawCalls, triangles = counters.triangles;
    const start = performance.now();
    try {
      return render.call(this, scene, eye, ...args);
    } finally {
      const ms = performance.now() - start;
      const draws = counters.drawCalls - calls, tris = counters.triangles - triangles;
      if (outer) {
        outer.ms += ms;
        outer.calls += draws;
        outer.triangles += tris;
      }
      parent = outer;
      frame.passes.push([name(scene, eye), ms - children.ms, draws - children.calls, tris - children.triangles]);
    }
  };

  if (materials) {
    const draw = renderer.renderObject;
    const groups = new WeakMap();
    function group(object, geometry, material) {
      for (let o = object; o; o = o.parent) if (o === car) return 'Car';
      if (geometry.hasAttribute('card')) return 'Foliage and wood';
      return material.name || material.constructor.name;
    }

    renderer.renderObject = function (object, scene, eye, geometry, material) {
      if (!frame || eye !== camera) return draw.apply(this, arguments);
      // The first object using the sun may trigger all three shadow maps.
      const nested = parent;
      const calls = counters.drawCalls - nested.calls, triangles = counters.triangles - nested.triangles;
      const start = performance.now() - nested.ms;
      const result = draw.apply(this, arguments);
      const ms = performance.now() - nested.ms - start;
      let key = groups.get(object);
      if (!key || key.material !== material) {
        key = { material, name: group(object, geometry, material) };
        groups.set(object, key);
      }
      const totals = frame.materials[key.name] ??= [0, 0, 0];
      totals[0] += ms;
      totals[1] += counters.drawCalls - nested.calls - calls;
      totals[2] += counters.triangles - nested.triangles - triangles;
      return result;
    };
  }

  queue.submit = (buffers) => {
    if (frame && !firstSubmit) firstSubmit = performance.now();
    submit(buffers);
  };
  return {
    start(metres, sun, vehicle) {
      car = vehicle;
      lights = sun.shadow.shadowNode?.lights;
      rtt = bloom = firstSubmit = 0;
      frame = { metres, passes: [], start: performance.now() };
      if (materials) frame.materials = Object.create(null);
    },
    end() {
      const sample = frame, start = firstSubmit;
      frame = null;
      sample.cpu = performance.now() - sample.start;
      frames.push(sample);
      // This includes submission gaps and earlier queued work. Never add it to CPU time.
      if (start && frames.length % 7 === 0) {
        queue.onSubmittedWorkDone().then(() => { sample.span = performance.now() - start; });
      }
    },
  };
}

export async function tracePasses(page, materials = false) {
  await page.route('**/src/main.ts*', async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    for (const [anchor, code] of [
      ['const pipeline = new', `const profilePasses = (${passRecorder})(renderer, camera, ${materials}, window.renderPassFrames = []);`],
      ['cullTiles(camera.position', 'if (logging) profilePasses.start(along, sun, carMesh.group);'],
      ['effectTimer?.end();', 'if (logging) profilePasses.end();'],
    ]) {
      if (body.split(anchor).length !== 2) throw new Error('Review Vite profiling hook at ' + anchor);
      body = body.replace(anchor, () => code + anchor);
    }
    await route.fulfill({ response, body });
  });
}

export function printPasses(frames, distance) {
  for (const [start, end] of [[0, distance], [500, 1100]]) {
    const section = frames.filter((f) => f.metres >= start && f.metres < end);
    if (!section.length || !section.every((f) => f.passes.some(([name]) => name === 'Main camera'))) {
      throw new Error('Missing camera pass. Check Three renderer hooks.');
    }
    const spans = section.map((f) => f.span).filter(Number.isFinite);
    const mean = (v) => (v.reduce((sum, n) => sum + n, 0) / v.length).toFixed(2);
    console.log(start, 'to', end, 'm, means over', section.length, 'frames, CPU including setup', mean(section.map((f) => f.cpu)),
      'ms, submit to completion', spans.length ? mean(spans) : 'unavailable', 'ms, samples', spans.length);
    printMeans(section, false);
    if (section[0].materials) {
      console.log('Main camera materials, per frame (CPU inside object draws only)');
      printMeans(section, true);
    }
  }
}

function printMeans(section, materials) {
  const totals = new Map();
  function add(name, ms, calls, triangles) {
    if (!totals.has(name)) totals.set(name, { passes: 0, cpuMs: 0, calls: 0, triangles: 0 });
    const t = totals.get(name);
    t.passes++;
    t.cpuMs += ms;
    t.calls += calls;
    t.triangles += triangles;
  }
  for (const f of section) {
    if (materials) {
      for (const [name, values] of Object.entries(f.materials)) add(name, ...values);
    } else {
      for (const pass of f.passes) add(...pass);
    }
  }
  for (const t of totals.values()) {
    if (materials) delete t.passes;
    for (const k of Object.keys(t)) t[k] = Number((t[k] / section.length).toFixed(3));
  }
  const rows = [...totals];
  if (materials) rows.sort((a, b) => b[1].cpuMs - a[1].cpuMs);
  console.table(Object.fromEntries(rows));
}
