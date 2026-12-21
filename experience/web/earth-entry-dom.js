// 10/09 C2 (sixth cut): real DOM wiring for the earth entry.
// Single writer mounts this inside index.html at one mount point; this
// module only renders earth-entry-ui viewModel/scienceView and sends
// earth-entry events. It never writes stage/subject itself, never reads
// the catalog directly (viewModel is the only truth), and stage-derived
// disabled/hidden states come from the view model alone. Science scope
// 6 / experience scope 9 isolation is inherited from viewModel; this
// layer cannot mix them. Buttons are plain <button>s; orbit drag/wheel
// stay on the canvas (desktop 91beca4), DOM clicks never unlock audio
// except an explicit play gesture handled by the audio bridge owner.
(function (global) {
  'use strict';
  function el(doc, tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  // Pure spec of what will be rendered; testable without a DOM.
  function domSpec(vm, science) {
    if (!vm || vm.ok !== true || !vm.panels || !vm.buttons ||
        !Array.isArray(vm.subjects) ||
        ['Globe','Select','Follow','Arrived','Science'].indexOf(vm.stage) < 0)
      return { ok: false, reason: 'invalid viewModel' };
    var panels = [];
    if (vm.panels.globe) panels.push('globe');
    if (vm.panels.subjectList) panels.push('subjectList');
    if (vm.panels.followHud) panels.push('followHud');
    if (vm.panels.arrived) panels.push('arrived');
    if (vm.panels.science) panels.push('science');
    return {
      ok: true, stage: vm.stage, subjectId: vm.subjectId,
      panels: panels,
      buttons: [
        { id: 'openSelect', label: '选择迁徙案例', enabled: vm.buttons.openSelect === true, event: 'OpenSelect' },
        { id: 'startFollow', label: '开始伴飞', enabled: vm.buttons.startFollow === true, event: 'StartFollow' },
        { id: 'openScience', label: '查看科研结论', enabled: vm.buttons.openScience === true, event: 'OpenScience' },
        { id: 'returnGlobe', label: '返回地球', enabled: vm.buttons.returnGlobe === true, event: 'ReturnGlobe' },
        // resetOrbit is a camera action, not a stage event: enabled only
        // in Follow (controls.resetOrbit), dispatched via onResetOrbit.
        { id: 'resetOrbit', label: '镜头复位', enabled: vm.buttons.resetOrbit === true, event: null },
      ],
      subjects: vm.subjects.map(function (s) {
        return { id: s.id, label: s.label, selectable: s.selectable === true,
                 startable: s.startable === true, firstCase: s.firstCase === true,
                 note: s.note || null,
                 selected: vm.subjectId === s.id };
      }),
      science: (vm.panels.science && science && science.ok === true &&
        science.speciesScope === 6 &&
        vm.subjectId != null && science.subjectId === vm.subjectId &&
        science.tracks && science.detections && science.inCircle &&
        typeof science.tracks.display === 'string' && science.tracks.display.trim() &&
        typeof science.detections.display === 'string' && science.detections.display.trim() &&
        typeof science.inCircle.display === 'string' && science.inCircle.display.trim() &&
        typeof science.verdictLabel === 'string' &&
        science.verdictLabel.trim() &&
        [science.tracks, science.detections, science.inCircle].every(
          function (r) { return r.source == null || typeof r.source === 'string'; })) ? {
        subjectId: science.subjectId, firstCase: science.firstCase === true,
        speciesScope: science.speciesScope,
        rows: [
          { key: 'tracks', label: '追踪个体', display: science.tracks.display, source: science.tracks.source },
          { key: 'detections', label: '检出', display: science.detections.display, source: science.detections.source },
          { key: 'inCircle', label: '入圈', display: science.inCircle.display, source: science.inCircle.source },
        ],
        verdictLabel: science.verdictLabel,
      } : null,
      scienceMissing: vm.panels.science && !(science && science.ok === true &&
        science.speciesScope === 6 && vm.subjectId != null &&
        science.subjectId === vm.subjectId &&
        science.tracks && science.detections && science.inCircle &&
        typeof science.tracks.display === 'string' && science.tracks.display.trim() &&
        typeof science.detections.display === 'string' && science.detections.display.trim() &&
        typeof science.inCircle.display === 'string' && science.inCircle.display.trim() &&
        typeof science.verdictLabel === 'string' &&
        science.verdictLabel.trim() &&
        [science.tracks, science.detections, science.inCircle].every(
          function (r) { return r.source == null || typeof r.source === 'string'; })),
    };
  }
  // Render into root (cleared first: re-render is idempotent, no
  // duplicate bindings survive). handlers: {onEvent(event,arg)->result,
  // onResetOrbit(), onSelect(id)}; caller wires onEvent to entry.apply
  // and re-renders after every event (mount point must not be occluded
  // by the canvas; single writer verifies in index.html).
  // Returns the spec rendered. Illegal clicks are impossible for
  // disabled buttons; even if dispatched, entry.apply rejects with zero
  // side effects and the caller re-renders from the unchanged stage.
  function render(root, vm, science, handlers) {
    var spec = domSpec(vm, science);
    if (!root || !root.ownerDocument) return { ok: false, reason: 'no root/document' };
    var doc = root.ownerDocument;
    while (root.firstChild) root.removeChild(root.firstChild);
    if (!spec.ok) {
      root.appendChild(el(doc, 'p', 'tidal-entry-error', '入口状态未知'));
      return spec;
    }
    handlers = handlers || {};
    var wrap = el(doc, 'section', 'tidal-earth-entry');
    wrap.dataset.stage = spec.stage;
    if (spec.panels.indexOf('subjectList') >= 0) {
      var list = el(doc, 'ul', 'tidal-subject-list');
      spec.subjects.forEach(function (s) {
        var li = el(doc, 'li', s.selected ? 'selected' : '');
        var b = el(doc, 'button', 'tidal-subject',
          s.label + (s.firstCase ? '（首个重点案例）' : ''));
        b.type = 'button'; b.disabled = !s.selectable;
        b.dataset.subjectId = s.id;
        b.addEventListener('click', function () {
          if (b.disabled) return; // disabled: zero callbacks, zero effects
          if (handlers.onSelect) handlers.onSelect(s.id);
          else if (handlers.onEvent) handlers.onEvent('ChooseSubject', s.id);
        });
        li.appendChild(b);
        if (s.note) li.appendChild(el(doc, 'span', 'tidal-subject-note', s.note));
        list.appendChild(li);
      });
      wrap.appendChild(list);
    }
    if (spec.panels.indexOf('followHud') >= 0)
      wrap.appendChild(el(doc, 'p', 'tidal-follow-hud',
        '伴飞中：拖动绕雁观察，滚轮缩放，空格播放/暂停'));
    if (spec.panels.indexOf('arrived') >= 0)
      wrap.appendChild(el(doc, 'p', 'tidal-arrived', '已抵达终点'));
    if (spec.science) {
      var sc = el(doc, 'section', 'tidal-science');
      sc.appendChild(el(doc, 'h2', '', '科研结论（六物种口径）'));
      spec.science.rows.forEach(function (r) {
        sc.appendChild(el(doc, 'p', 'tidal-science-row',
          r.label + '：' + r.display + (r.source ? '（' + r.source + '）' : '')));
      });
      sc.appendChild(el(doc, 'p', 'tidal-verdict', spec.science.verdictLabel));
      wrap.appendChild(sc);
    } else if (spec.scienceMissing) {
      wrap.appendChild(el(doc, 'p', 'tidal-science-missing',
        '科研数据未知（unknown），不以 0 代替'));
    }
    var bar = el(doc, 'nav', 'tidal-entry-bar');
    spec.buttons.forEach(function (btn) {
      var b = el(doc, 'button', 'tidal-entry-btn', btn.label);
      b.type = 'button'; b.disabled = !btn.enabled;
      b.dataset.action = btn.id;
      b.addEventListener('click', function () {
        if (b.disabled) return; // disabled: zero callbacks, zero effects
        if (btn.id === 'resetOrbit') {
          if (handlers.onResetOrbit) handlers.onResetOrbit();
        } else if (handlers.onEvent) handlers.onEvent(btn.event);
      });
      bar.appendChild(b);
    });
    wrap.appendChild(bar);
    root.appendChild(wrap);
    return spec;
  }
  var api = { domSpec: domSpec, render: render };
  global.TidalEarthEntryDom = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
