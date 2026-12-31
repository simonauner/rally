// Playwright-only instrumentation. Keep the extra clock reads and Three internals out of the game.
function passRecorder(renderer, camera) {
  const render = renderer._renderScene;
  const counters = renderer.info.render;
  const queue = renderer.backend.device.queue;
  const submit = queue.submit.bind(queue);
  const frames = window.renderPassFrames = [];
  let frame, parent, lights, firstSubmit, rtt, bloom;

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

  queue.submit = (buffers) => {
    if (frame && !firstSubmit) firstSubmit = performance.now();
    submit(buffers);
  };
  return {
    start(metres, sun) {
      lights = sun.shadow.shadowNode?.lights;
      rtt = bloom = firstSubmit = 0;
      frame = { metres, passes: [], start: performance.now() };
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

export async function tracePasses(page) {
  await page.route('**/src/main.ts*', async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    for (const [anchor, code] of [
      ['const pipeline = new', `const profilePasses = (${passRecorder})(renderer, camera);`],
      ['cullTiles(camera.position', 'if (logging) profilePasses.start(along, sun);'],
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
    const totals = new Map();
    for (const f of section) {
      for (const [name, ms, calls, triangles] of f.passes) {
        if (!totals.has(name)) totals.set(name, { passes: 0, cpuMs: 0, calls: 0, triangles: 0 });
        const t = totals.get(name);
        t.passes++;
        t.cpuMs += ms;
        t.calls += calls;
        t.triangles += triangles;
      }
    }
    const spans = section.map((f) => f.span).filter(Number.isFinite);
    const mean = (v) => (v.reduce((sum, n) => sum + n, 0) / v.length).toFixed(2);
    console.log(start, 'to', end, 'm, means over', section.length, 'frames, CPU including setup', mean(section.map((f) => f.cpu)),
      'ms, submit to completion', spans.length ? mean(spans) : 'unavailable', 'ms, samples', spans.length);
    for (const t of totals.values()) {
      for (const k of Object.keys(t)) t[k] = Number((t[k] / section.length).toFixed(3));
    }
    console.table(Object.fromEntries(totals));
  }
}
