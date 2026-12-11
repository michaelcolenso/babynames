(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const { storms, totals, land, lines } = stormData;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const stories = {
    Hugo: 'Hugo was already gaining ground in the late 1980s. The climb continued for three years after the storm.',
    Andrew:
      'Andrew peaked in this window five years before the hurricane. The decline was already well underway by 1992.',
    Katrina:
      'Katrina was already fading in the late 1990s. A brief rebound ended in 2005. By 2008, fewer than a third as many girls received the name as in the storm year.',
    Sandy:
      'Sandy fell sharply in the decade leading up to the storm. The next two years looked much like 2012.',
    Harvey: 'Harvey dipped the year after the storm, then surged past its 2017 level in 2022.',
    Irma: 'Irma dipped for two years after the hurricane. By 2020 the name was close to its pre-storm level again.',
    Florence:
      'Florence was in the middle of a revival when the hurricane came ashore. The name kept climbing every year through 2025.',
    Ian: 'Ian held close to its 2022 level for two more years before a drop in 2025.',
  };
  const picker = $('#storm');
  storms.forEach((s) => picker.add(new Option(s.name + ' · ' + s.year, s.name)));
  let current, rates, frame, playback;
  const num = (value) => value.toLocaleString('en-US', { maximumFractionDigits: rates ? 2 : 0 });
  const change = (value) => (value < 0 ? '−' : '+') + Math.abs(value).toFixed(1) + '%';
  const pointColor = (value) => (value < 0 ? '#ff9b77' : '#76dfd1');

  function measure(storm) {
    const series = storm.counts.map((count, i) => {
      const year = storm.year - 10 + i;
      const total = totals[year][storm.sex === 'M' ? 0 : 1];
      return { year, value: rates ? (count / total) * 100000 : count };
    });
    const before = d3.mean(series.slice(7, 10), (d) => d.value);
    const after = d3.mean(series.slice(11, 14), (d) => d.value);
    return { series, before, after, delta: (after / before - 1) * 100 };
  }

  function drawChart() {
    const { series, before, after, delta } = measure(current);
    const group = current.sex === 'M' ? 'boys' : 'girls';
    const year = current.year;
    $('#delta').textContent = change(delta);
    $('#delta').style.color = pointColor(delta);
    $('#detail').innerHTML =
      '<strong>' +
      num(before) +
      ' → ' +
      num(after) +
      (rates ? ' per 100k' : ' ' + group + ' per year') +
      '</strong><br>3 years before vs. 3 years after';
    $('#title').textContent = 'Babies named ' + current.name;
    $('#units').textContent = rates
      ? 'Per 100,000 U.S. ' + group + ' born each year'
      : 'U.S. ' + group + ' born each year';
    $('#story').textContent = stories[current.name];
    const svg = d3.select('.plot svg');
    const { width, height } = svg.node().getBoundingClientRect();
    const small = width < 540;
    const bottom = height - 30;
    const x = d3.scaleLinear([series[0].year, series.at(-1).year], [small ? 43 : 58, width - 20]);
    const y = d3.scaleLinear([0, d3.max(series, (d) => d.value)], [bottom, 44]).nice(4);
    const center = x(year);
    svg.selectAll('*').remove();
    svg.attr('aria-valuemin', series[0].year).attr('aria-valuemax', series.at(-1).year);
    const defs = svg.append('defs');
    const grid = svg.append('g');
    for (const tick of y.ticks(4)) {
      grid
        .append('line')
        .attr('x1', x.range()[0])
        .attr('x2', x.range()[1])
        .attr('y1', y(tick))
        .attr('y2', y(tick))
        .attr('stroke', tick ? '#ffffff18' : '#ffffff40');
      grid
        .append('text')
        .attr('x', x.range()[0] - 10)
        .attr('y', y(tick) + 4)
        .attr('text-anchor', 'end')
        .text(num(tick));
    }
    const ticks = series.filter(
      (d, i) => (i % (small ? 5 : 2) === 0 || d.year === year) && x(series.at(-1).year) - x(d.year) > 42,
    );
    ticks.push(series.at(-1));
    for (const d of ticks) {
      grid
        .append('text')
        .attr('x', x(d.year))
        .attr('y', height - 7)
        .attr('text-anchor', 'middle')
        .style('fill', d.year === year ? '#ffbc95' : null)
        .text(d.year);
    }
    const line = d3
      .line()
      .x((d) => x(d.year))
      .y((d) => y(d.value))
      .curve(d3.curveMonotoneX);
    const area = d3
      .area()
      .x((d) => x(d.year))
      .y0(bottom)
      .y1((d) => y(d.value))
      .curve(d3.curveMonotoneX);
    for (const [id, color, start, end] of [
      ['before', '#76dfd1', 0, center],
      ['after', '#ff9b77', center, width],
    ]) {
      const gradient = defs
        .append('linearGradient')
        .attr('id', id)
        .attr('x2', 0)
        .attr('gradientUnits', 'userSpaceOnUse')
        .attr('y1', 44)
        .attr('y2', bottom);
      gradient.append('stop').attr('stop-color', color).attr('stop-opacity', 0.32);
      gradient.append('stop').attr('offset', 1).attr('stop-color', color).attr('stop-opacity', 0.015);
      defs
        .append('clipPath')
        .attr('id', id + 'Clip')
        .append('rect')
        .attr('x', start)
        .attr('width', end - start)
        .attr('height', height);
      const side = svg.append('g').attr('clip-path', 'url(#' + id + 'Clip)');
      side
        .append('path')
        .attr('d', area(series))
        .attr('fill', 'url(#' + id + ')');
      side
        .append('path')
        .attr('d', line(series))
        .attr('stroke', color)
        .attr('stroke-width', 3)
        .attr('fill', 'none');
    }
    svg
      .append('line')
      .attr('x1', center)
      .attr('x2', center)
      .attr('y1', 30)
      .attr('y2', bottom)
      .attr('stroke', '#ffba90')
      .attr('stroke-dasharray', '4 4');
    svg
      .append('text')
      .attr('x', center)
      .attr('y', 21)
      .attr('text-anchor', 'middle')
      .style('fill', '#ffbc95')
      .text(current.name + ' · ' + year);
    svg
      .append('g')
      .selectAll('circle')
      .data(series)
      .join('circle')
      .attr('cx', (d) => x(d.year))
      .attr('cy', (d) => y(d.value))
      .attr('r', (d) => (d.year === year ? 5 : small ? 2.3 : 3.2))
      .attr('fill', (d) => (d.year === year ? '#fff5dd' : d.year < year ? '#76dfd1' : '#ff9b77'))
      .attr('stroke', '#0a1c26')
      .attr('stroke-width', 1.4);
    const labels = svg.append('g');
    for (const d of [series[0], series[10], series.at(-1)]) {
      const isStorm = d.year === year;
      const labelWidth = num(d.value).length * (small ? 7 : 8);
      const rightEdge = x(d.year) + (isStorm ? -10 : 0);
      const leftEdge = d === series[0] ? rightEdge : rightEdge - labelWidth;
      const nearby = series.filter(
        (point) => point === d || (x(point.year) >= leftEdge - 8 && x(point.year) <= leftEdge + labelWidth + 8),
      );
      const labelY = d3.min(nearby, (point) => y(point.value)) - 13;
      labels
        .append('text')
        .attr('class', 'mark')
        .attr('x', rightEdge)
        .attr('y', labelY)
        .attr('text-anchor', d === series[0] ? 'start' : 'end')
        .style('paint-order', 'stroke')
        .attr('stroke', '#0a1c26')
        .attr('stroke-width', 4)
        .text(num(d.value));
    }
    const focus = svg
      .append('circle')
      .attr('r', 6)
      .attr('stroke', '#fff')
      .attr('stroke-width', 2)
      .attr('fill', '#102731');
    let index = 10;
    function inspect(i, show = true) {
      index = Math.min(series.length - 1, Math.max(0, i));
      const d = series[index];
      const label = d.year + ' · ' + num(d.value) + (rates ? ' per 100k' : ' ' + group);
      svg.attr('aria-valuenow', d.year).attr('aria-valuetext', label);
      focus
        .attr('cx', x(d.year))
        .attr('cy', y(d.value))
        .attr('visibility', show ? 'visible' : 'hidden');
      labels.attr('visibility', show ? 'hidden' : 'visible');
      const tip = $('#tip');
      tip.hidden = !show;
      tip.textContent = label;
      const half = tip.offsetWidth / 2;
      tip.style.left = Math.max(half, Math.min(width - half, x(d.year))) + 'px';
      tip.style.top = y(d.value) - 46 + 'px';
    }
    inspect(10, false);
    svg
      .on('pointermove pointerdown', (event) =>
        inspect(Math.round(x.invert(d3.pointer(event)[0])) - series[0].year),
      )
      .on('pointerleave blur', () => inspect(index, false))
      .on('focus', () => inspect(index))
      .on('keydown', (event) => {
        const target = {
          ArrowRight: index + 1,
          ArrowLeft: index - 1,
          Home: 0,
          End: series.length - 1,
          Escape: index,
        };
        if (!Object.hasOwn(target, event.key)) return;
        event.preventDefault();
        inspect(target[event.key], event.key !== 'Escape');
      });
  }

  function drawComparisons() {
    $('#comparison').textContent =
      'Change in average annual ' +
      (rates ? 'rates' : 'birth counts') +
      ' across the three years on either side of each storm. Select a name to explore.';
    const buttons = d3
      .select('#others')
      .selectAll('button')
      .data(storms)
      .join('button')
      .attr('aria-pressed', (s) => s === current)
      .on('click', (_, s) => {
        choose(s);
        picker.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: reduced.matches ? 'instant' : 'smooth' });
      });
    buttons.each(function (s) {
      const { series, delta } = measure(s);
      const button = d3.select(this);
      button.selectAll('*').remove();
      button.append('span').text(s.name);
      button.append('small').text(s.year);
      const svg = button
        .append('svg')
        .attr('aria-hidden', true)
        .attr('viewBox', '0 0 150 50')
        .attr('preserveAspectRatio', 'none');
      const x = d3.scaleLinear([0, series.length - 1], [1, 149]);
      const y = d3.scaleLinear([0, d3.max(series, (d) => d.value)], [49, 2]);
      svg
        .append('path')
        .attr('d', 'M' + x(10) + ' 0v50')
        .attr('stroke', '#829296')
        .attr('stroke-dasharray', '3 3');
      const line = d3
        .line()
        .x((d) => x(d.year - s.year + 10))
        .y((d) => y(d.value))
        .curve(d3.curveMonotoneX);
      for (const [part, color] of [
        [series.slice(0, 11), '#76dfd1'],
        [series.slice(10), '#ff9b77'],
      ]) {
        svg
          .append('path')
          .attr('d', line(part))
          .attr('stroke', color)
          .attr('fill', 'none')
          .attr('stroke-width', 2)
          .attr('vector-effect', 'non-scaling-stroke');
      }
      button.append('b').style('color', pointColor(delta)).text(change(delta));
    });
  }

  // North-up regional view, centered on a selected NOAA observation over water.
  const cities = [
    ['New Orleans', -90.07, 29.95],
    ['Miami', -80.19, 25.76],
    ['Houston', -95.37, 29.76],
    ['Tampa', -82.46, 27.95],
    ['Havana', -82.37, 23.11],
    ['Atlanta', -84.39, 33.75],
    ['Charleston', -79.93, 32.78],
    ['New York', -74.01, 40.71],
    ['Boston', -71.06, 42.36],
    ['Washington', -77.04, 38.91],
    ['Norfolk', -76.29, 36.85],
    ['Raleigh', -78.64, 35.78],
    ['Nassau', -77.35, 25.05],
    ['Jacksonville', -81.65, 30.33],
    ['San Antonio', -98.49, 29.42],
    ['Memphis', -90.05, 35.15],
    ['Savannah', -81.09, 32.08],
    ['Mérida', -89.62, 20.97],
  ];
  const tau = Math.PI * 2;
  function dot(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, tau);
    ctx.fill();
  }
  function context(canvas, w, h) {
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    return ctx;
  }

  // A seeded illustration of spiral rainbands. Only the center follows the data.
  function buildSpiral() {
    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = 900;
    const ctx = sprite.getContext('2d');
    ctx.translate(450, 450);
    const random = d3.randomLcg(0.61);
    const normal = d3.randomNormal.source(random)(0, 1);
    const halo = ctx.createRadialGradient(0, 0, 14, 0, 0, 400);
    halo.addColorStop(0, '#fff6dccc');
    halo.addColorStop(0.1, '#ffd5ac85');
    halo.addColorStop(0.4, '#ffa47630');
    halo.addColorStop(1, '#ff915100');
    dot(ctx, 0, 0, 400, halo);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 22500; i++) {
      const arm = i % 5;
      const r = 19 + Math.pow(random(), 1.45) * (arm % 2 ? 280 : 396);
      const theta =
        (arm * tau) / 5 + 2.4 * Math.log(r / 90) + normal() * 0.25 + 0.23 * Math.sin(r / 60 + arm);
      const fade = Math.pow(1 - r / 425, 1.55);
      const length = (0.01 + random() ** 3 * 0.36) * (arm % 2 ? 0.6 : 1);
      ctx.strokeStyle = random() > 0.45 ? '#ffa16b' : '#ffe6bd';
      ctx.globalAlpha = (0.08 + random() * 0.62) * fade;
      ctx.lineWidth = 0.5 + random() * 1.6;
      ctx.beginPath();
      for (let k = 0; k <= 5; k++) {
        const a = theta + (length * k) / 5;
        const radius = r * (1 + (0.28 * length * k) / 5) + Math.sin(5 * a + r / 32) * r * 0.018;
        ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
      }
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    dot(ctx, 0, 0, 18, '#081721');
    dot(ctx, 0, 0, 7, '#fff9e5');
    return sprite;
  }
  const spiral = buildSpiral();
  const atlas = $('#atlas');
  const weather = $('#weather');
  const replay = $('.replay');

  function drawAtlas() {
    stopReplay();
    const { width: w, height: h } = atlas.getBoundingClientRect();
    const compact = matchMedia('(max-width:760px)').matches;
    const ctx = context(atlas, w, h);
    const [lon, lat] = current.track[current.focus];
    const scale = Math.min(h / 17, w / (compact ? 21 : 32));
    const cx = w * (compact ? 0.49 : 0.56);
    const cy = h * (compact ? 0.48 : 0.52);
    const project = ([lng, latitude]) => [
      cx + (lng - lon) * scale * Math.cos((lat * Math.PI) / 180),
      cy + (lat - latitude) * scale,
    ];
    ctx.fillStyle = '#071c29';
    ctx.fillRect(0, 0, w, h);
    const ocean = ctx.createRadialGradient(cx, cy, 0, cx, cy, w * 0.62);
    ocean.addColorStop(0, '#104055');
    ocean.addColorStop(1, '#081821');
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, w, h);
    const grid = new Path2D();
    for (let lng = -120; lng <= -40; lng += 2) {
      const [x] = project([lng, lat]);
      grid.moveTo(x, 0);
      grid.lineTo(x, h);
    }
    for (let latitude = 5; latitude <= 60; latitude += 2) {
      const [, y] = project([lon, latitude]);
      grid.moveTo(0, y);
      grid.lineTo(w, y);
    }
    ctx.strokeStyle = '#93d9e01c';
    ctx.lineWidth = 0.7;
    ctx.stroke(grid);
    const paths = (shapes) => {
      const path = new Path2D();
      for (const shape of shapes) {
        path.moveTo(...project(shape[0]));
        for (let i = 1; i < shape.length; i++) path.lineTo(...project(shape[i]));
      }
      return path;
    };
    const shore = paths(land);
    ctx.lineJoin = 'round';
    for (const width of [36, 24, 14, 7]) {
      ctx.strokeStyle = '#4babab0d';
      ctx.lineWidth = width;
      ctx.stroke(shore);
    }
    ctx.fillStyle = '#173a41';
    ctx.fill(shore);
    ctx.save();
    ctx.clip(shore);
    const random = d3.randomLcg(0.342);
    for (let y = 0; y < h; y += 3.2) {
      for (let x = 0; x < w; x += 3.2) {
        ctx.globalAlpha = 0.04 + random() * 0.21;
        ctx.fillStyle = '#9de5d8';
        ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.restore();
    ctx.strokeStyle = '#6a9e9d8c';
    ctx.lineWidth = 0.9;
    ctx.stroke(paths(lines));
    ctx.strokeStyle = '#82c8bdcc';
    ctx.lineWidth = 1;
    ctx.stroke(shore);
    const positions = current.track.map(project);
    const placed = [];
    ctx.font = '12px system-ui';
    for (const [name, lng, latitude] of cities) {
      const [x, y] = project([lng, latitude]);
      if (y < 24 || y > h - 68 || Math.hypot(x - cx, y - cy) < scale * 3.7) continue;
      const dir = x > cx ? 1 : -1;
      const end = x + dir * (ctx.measureText(name).width + 9);
      const left = Math.min(x, end);
      const right = Math.max(x, end);
      if (left < (compact ? 8 : w * 0.26) || right > w - 8) continue;
      if (placed.some((box) => Math.abs(box.y - y) < 18 && left < box.right + 8 && right > box.left - 8))
        continue;
      if (positions.some(([px, py]) => Math.abs(py - y) < 10 && px > left - 4 && px < right + 4)) continue;
      placed.push({ left, right, y });
      dot(ctx, x, y, 2.4, '#dae7df');
      ctx.textAlign = dir > 0 ? 'left' : 'right';
      ctx.shadowColor = '#071823';
      ctx.shadowBlur = 4;
      ctx.fillStyle = '#d4e3dd';
      ctx.fillText(name, x + dir * 8, y + 4);
    }
    ctx.shadowBlur = 0;
    atlas.setAttribute(
      'aria-label',
      current.name + ' regional storm track, ' + current.year + '. Dates and sustained winds from NOAA.',
    );
    const visible = positions
      .map(([x, y], i) => ({ x, y, i }))
      .filter((p) => p.x > (compact ? 12 : w * 0.28) && p.x < w - 10 && p.y > 12 && p.y < h - 54);
    const start = visible[0].i;
    const end = visible.at(-1).i;
    const overlay = context(weather, w, h);
    const size = Math.min(h * 1.1, w * 0.73, scale * 19);
    function render(step, complete) {
      const i = Math.floor(step);
      const next = Math.min(i + 1, end);
      const x = d3.interpolateNumber(positions[i][0], positions[next][0])(step - i);
      const y = d3.interpolateNumber(positions[i][1], positions[next][1])(step - i);
      overlay.clearRect(0, 0, w, h);
      overlay.save();
      overlay.translate(x, y);
      overlay.rotate((current.focus - step) * 0.22);
      overlay.drawImage(spiral, -size / 2, -size / 2, size, size);
      overlay.restore();
      const route = complete ? positions : positions.slice(start, i + 1).concat([[x, y]]);
      const track = new Path2D();
      track.moveTo(...route[0]);
      route.forEach((p) => track.lineTo(...p));
      overlay.lineWidth = 2.2;
      overlay.strokeStyle = '#ff9869';
      overlay.shadowBlur = 7;
      overlay.shadowColor = '#fc824f';
      overlay.stroke(track);
      overlay.shadowBlur = 0;
      for (const [px, py] of route) {
        if (Math.hypot(x - px, y - py) < 10) continue;
        dot(overlay, px, py, 3.6, '#7a402c');
        dot(overlay, px, py, 2.5, '#ffd2ae');
      }
      dot(overlay, x, y, 6, '#0e202b');
      dot(overlay, x, y, 3, '#fff5dd');
      const [, , wind, time] = current.track[i];
      const date = new Date(Date.UTC(current.year, +time.slice(0, 2) - 1, +time.slice(2, 4)));
      const label = date.toLocaleDateString('en-US', {
        timeZone: 'UTC',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      $('#fix').textContent = label + ' · ' + Math.round((wind * 1.15078) / 5) * 5 + ' mph';
    }
    render(current.focus, true);
    playback = () => {
      const started = performance.now();
      const duration = Math.max(4500, (end - start) * 230);
      function tick(time) {
        const elapsed = Math.max(0, time - started);
        const progress = Math.min(1, elapsed / duration);
        const step = start + progress * (end - start);
        render(reduced.matches ? Math.floor(step) : step, false);
        if (elapsed < duration + 800) frame = requestAnimationFrame(tick);
        else {
          stopReplay();
          render(current.focus, true);
        }
      }
      frame = requestAnimationFrame(tick);
    };
  }

  function stopReplay() {
    cancelAnimationFrame(frame);
    frame = null;
    $('.replay span').textContent = 'Replay track';
    $('.replay path').setAttribute('d', 'M3 2 13 8 3 14Z');
  }
  replay.onclick = () => {
    if (frame) return drawAtlas();
    $('.replay span').textContent = 'Stop replay';
    $('.replay path').setAttribute('d', 'M3 3H13V13H3Z');
    playback();
  };

  function choose(s, rate = rates) {
    current = s;
    rates = rate;
    picker.value = s.name;
    $('#stormName').textContent = s.name;
    $('#stormYear').textContent = s.year;
    $('#counts').setAttribute('aria-pressed', !rates);
    $('#rates').setAttribute('aria-pressed', rates);
    drawAtlas();
    drawChart();
    drawComparisons();
    const hash = '#' + s.name.toLowerCase() + (rates ? '-rate' : '');
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }
  function fromLink() {
    const [name, unit] = location.hash.slice(1).split('-');
    choose(
      storms.find((s) => s.name.toLowerCase() === name) || storms.find((s) => s.name === 'Katrina'),
      unit === 'rate',
    );
  }
  picker.onchange = () => choose(storms[picker.selectedIndex]);
  $('#prev').onclick = () => choose(storms[(picker.selectedIndex + storms.length - 1) % storms.length]);
  $('#next').onclick = () => choose(storms[(picker.selectedIndex + 1) % storms.length]);
  $('#counts').onclick = () => choose(current, false);
  $('#rates').onclick = () => choose(current, true);
  $('.info').onclick = () => $('dialog').showModal();
  $('#share').onclick = async () => {
    const link = location.href;
    try {
      await navigator.clipboard.writeText(link);
      $('#share').classList.add('copied');
      $('#share span').textContent = 'Copied!';
      setTimeout(() => {
        $('#share').classList.remove('copied');
        $('#share span').textContent = 'Copy link';
      }, 1800);
    } catch {
      prompt('Copy the link to this storm', link);
    }
  };
  window.addEventListener('hashchange', fromLink);
  fromLink();
  new ResizeObserver(() => {
    drawAtlas();
    drawChart();
  }).observe($('.hero'));
})();
