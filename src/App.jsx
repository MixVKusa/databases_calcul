import { useState, useEffect, useCallback, useMemo } from 'react';
import { Line, Radar } from 'react-chartjs-2';
import {
  Chart as ChartJS, LineElement, PointElement, LinearScale, CategoryScale,
  RadialLinearScale, Tooltip, Legend, Filler
} from 'chart.js';
import {
  LS, PRESETS, Q_FORMULAS, Q_LETTERS, L_DESCRIPTIONS, SYSTEM_SYMBOLS, L_ODE_STRUCTURE
} from './config.js';
import { solve, MODEL_F, L_STAR } from './calc.js';

ChartJS.register(
  LineElement, PointElement, LinearScale, CategoryScale,
  RadialLinearScale, Tooltip, Legend, Filler
);

const TABS = [
  { id: 'graph',    label: '1. График' },
  { id: 'formulas', label: '2. Формулы' },
  { id: 'params',   label: '3. Показатели и возмущения' },
  { id: 'radar',    label: '4. Лепестковые диаграммы' },
];

const SYSTEM_FORMULAS = [
  {
    latex: 'dLᵢ / dt = (1 / L*ᵢ) · (Gᵢ(L**2, q) − Dᵢ(L**2, q))',
    note: 'Система ОДУ с квадратичными членами · метод Эйлера'
  },
  {
    latex: 'Lᵢ(t + Δt) = clamp( Lᵢ(t) + L̇ᵢ(t)·Δt , 0, 1 )',
    note: 'Шаг интегрирования'
  },
  {
    latex: 'AI = N_crit / 14 ,  N_crit = #{ i : Lᵢ(t) < Lᵢᵐⁱⁿ }',
    note: 'Индекс риска'
  }
];

const SUBSCRIPT_MAP = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉'
};

function toSubscriptCode(code) {
  const match = String(code || '').trim().match(/^([A-Za-zА-Яа-я]+)(\d+)$/);
  if (!match) return String(code || '').trim();
  const sub = match[2].split('').map(ch => SUBSCRIPT_MAP[ch] ?? ch).join('');
  return `${match[1]}${sub}`;
}

function renderSubscriptL(code) {
  const match = String(code || '').trim().match(/^([A-Za-zА-Яа-я]+)(\d+)$/);
  if (!match) return code;
  return (
    <>
      {match[1]}
      <sub>{match[2]}</sub>
    </>
  );
}

const endLabelsPlugin = {
  id: 'endLabels',
  afterDatasetsDraw(chart) {
    const { ctx, chartArea } = chart;
    if (!chartArea) return;
    ctx.save();
    ctx.font = "500 13px 'IBM Plex Mono', monospace";
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const h = 18;
    const gap = 4; // min vertical gap between label boxes
    const padX = 6;
    const labelX = chartArea.right + 10; // to the right of the plot

    // Collect labels with preferred Y = end of series
    const items = [];
    chart.data.datasets.forEach((dataset, i) => {
      if (dataset.label === 'Порог min') return;
      const meta = chart.getDatasetMeta(i);
      if (!meta || meta.hidden || !meta.data || !meta.data.length) return;
      const last = meta.data[meta.data.length - 1];
      if (!last || last.x == null || last.y == null || !Number.isFinite(last.y)) return;

      const plainId = dataset.lId || (dataset.label || '').split('·')[0].trim();
      const short = toSubscriptCode(plainId);
      const w = ctx.measureText(short).width + padX * 2;
      items.push({
        short,
        w,
        anchorY: last.y,
        anchorX: last.x,
        y: last.y,
      });
    });

    if (!items.length) {
      ctx.restore();
      return;
    }

    // Sort by preferred Y (top → bottom)
    items.sort((a, b) => a.anchorY - b.anchorY);

    // Resolve overlaps: push labels apart within [top, bottom]
    const top = chartArea.top + h / 2 + 1;
    const bottom = chartArea.bottom - h / 2 - 1;
    const minStep = h + gap;

    // Forward pass
    for (let i = 0; i < items.length; i++) {
      if (i === 0) {
        items[i].y = Math.max(top, Math.min(bottom, items[i].y));
      } else {
        const minY = items[i - 1].y + minStep;
        items[i].y = Math.max(minY, Math.min(bottom, items[i].y));
      }
    }
    // Backward pass if bottom overflow
    for (let i = items.length - 2; i >= 0; i--) {
      const maxY = items[i + 1].y - minStep;
      if (items[i].y > maxY) items[i].y = maxY;
    }
    // Clamp again to plot vertical range
    for (const it of items) {
      it.y = Math.max(top, Math.min(bottom, it.y));
    }
    // One more forward pass after clamp
    for (let i = 1; i < items.length; i++) {
      const minY = items[i - 1].y + minStep;
      if (items[i].y < minY) items[i].y = minY;
    }

    // Draw leader lines + boxes
    for (const it of items) {
      const boxX = labelX;
      const boxY = it.y - h / 2;

      // thin leader from series end to label
      ctx.beginPath();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1;
      ctx.moveTo(it.anchorX, it.anchorY);
      ctx.lineTo(boxX - 2, it.y);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, it.w, h, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#000000';
      ctx.fillText(it.short, boxX + padX, it.y);
    }
    ctx.restore();
  }
};

function rand(min, max, step = 0.05) {
  const n = Math.round((Math.random() * (max - min) + min) / step) * step;
  return Math.round(n * 100) / 100;
}

function randomizeL() {
  return LS.map(() => rand(0.2, 0.85, 0.05));
}

function randomizeQ() {
  return {
    q1: [rand(0.05, 0.35), rand(0.1, 0.5), rand(0.1, 0.6), rand(0, 6.28)],
    q2: [rand(0.05, 0.30), rand(0.1, 0.5), rand(0.1, 0.5), rand(0, 6.28)],
    q3: [rand(0.05, 0.40), rand(0.1, 0.5)],
    q4: [rand(0.02, 0.25), rand(0.05, 0.4), rand(0.1, 0.5)],
    q5: [rand(0.05, 0.35), rand(0.1, 0.5)],
  };
}

function SeriesSelectDialog({ open, onClose, selectedIndices, setSelectedIndices }) {
  if (!open) return null;

  const toggleIndex = (idx) => {
    setSelectedIndices(prev => {
      if (prev.includes(idx)) {
        return prev.length > 1 ? prev.filter(x => x !== idx) : prev;
      }
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="series-dialog-title">
      <div className="modal-card">
        <div className="modal-head">
          <h3 id="series-dialog-title">Выбор графиков для отображения</h3>
          <button type="button" className="btn-sm" onClick={onClose}>Закрыть</button>
        </div>

        <div className="modal-quick-row">
          <button
            type="button"
            className="btn-sm"
            onClick={() => setSelectedIndices([0, 1, 2, 3, 4, 5, 6])}
          >
            Первые семь (L₁–L₇)
          </button>
          <button
            type="button"
            className="btn-sm"
            onClick={() => setSelectedIndices([7, 8, 9, 10, 11, 12, 13])}
          >
            Вторые семь (L₈–L₁₄)
          </button>
          <button
            type="button"
            className="btn-sm"
            onClick={() => setSelectedIndices(LS.map((_, i) => i))}
          >
            Все 14
          </button>
        </div>

        <div className="dialog-series-list">
          {LS.map((item, idx) => {
            const checked = selectedIndices.includes(idx);
            return (
              <label key={item.id} className="dialog-series-item">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleIndex(idx)}
                />
                <span className="series-code">{renderSubscriptL(item.id)}</span>
                <span className="series-name">{item.name}</span>
              </label>
            );
          })}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-primary" onClick={onClose}>Готово</button>
        </div>
      </div>
    </div>
  );
}

function TabGraph({
  L, setL, q, setQ, tMax, setTMax, dt, setDt,
  data, loading, onCalculate, onRandomize, onReset,
  selectedIndices, onOpenDialog
}) {
  const updateL = (i, v) => setL(prev => prev.map((x, k) => k === i ? v : x));
  const updateQ = (key, i, v) => setQ(prev => ({
    ...prev, [key]: prev[key].map((x, k) => k === i ? v : x)
  }));

  const indicators = useMemo(() => {
    if (!data) return null;
    const last = data.L[data.L.length - 1];
    const activeVals = selectedIndices.map(i => last[i]);
    const critical = activeVals.filter((v, pos) => v < data.L_min[selectedIndices[pos]]).length;
    const avg = activeVals.reduce((a, b) => a + b, 0) / activeVals.length;
    const minVal = Math.min(...activeVals);
    const ai = critical / activeVals.length;
    return { avg, critical, minVal, last, ai };
  }, [data, selectedIndices]);

  const chartData = useMemo(() => {
    if (!data) return null;
    const { t, L: series } = data;

    const lines = selectedIndices.map((j) => {
      const item = LS[j];
      const subId = toSubscriptCode(item.id);
      return {
        label: `${subId} · ${item.name}`,
        lId: item.id,
        data: t.map((ti, i) => {
          const y = series[i][j];
          return { x: ti, y: Number.isFinite(y) ? y : null };
        }),
        borderColor: '#000000',
        backgroundColor: '#000000',
        borderWidth: 2,
        borderDash: [],
        pointRadius: 0,
        pointHoverRadius: 4,
        pointHitRadius: 10,
        tension: 0.15,
        fill: false,
        clip: false,
        spanGaps: false
      };
    });

    return { datasets: lines };
  }, [data, selectedIndices]);

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 300 },
    interaction: { mode: 'nearest', intersect: false, axis: 'x' },
    layout: { padding: { right: 88, top: 8, bottom: 4 } },
    plugins: {
      legend: {
        position: 'bottom',
        labels: {
          boxWidth: 16,
          boxHeight: 2,
          font: { size: 12, weight: '500', family: "'IBM Plex Mono', monospace" },
          padding: 10,
          color: '#000000',
          usePointStyle: false
        }
      },
      tooltip: {
        enabled: true,
        mode: 'nearest',
        intersect: false,
        axis: 'x',
        backgroundColor: '#000000',
        titleFont: { family: "'IBM Plex Mono', monospace", size: 12 },
        bodyFont: { family: "'IBM Plex Mono', monospace", size: 12 },
        padding: 12,
        cornerRadius: 8,
        displayColors: true,
        callbacks: {
          title: items => {
            const x = items[0]?.parsed?.x;
            return `t = ${Number(x).toFixed(2)} с`;
          },
          label: ctx => {
            const id = ctx.dataset.lId
              ? toSubscriptCode(ctx.dataset.lId)
              : (ctx.dataset.label || '').split('·')[0].trim();
            return `${id}: ${ctx.parsed.y.toFixed(3)}`;
          }
        }
      }
    },
    scales: {
      x: {
        type: 'linear',
        min: 0,
        max: data?.t?.length ? data.t[data.t.length - 1] : 1,
        title: {
          display: true,
          text: 'время t, с',
          font: { size: 12, weight: '600' },
          color: '#000000'
        },
        ticks: {
          maxTicksLimit: 11,
          font: { size: 11, family: "'IBM Plex Mono', monospace" },
          color: '#000000',
          callback: (v) => Number(v).toFixed(1)
        },
        grid: {
          color: 'rgba(0, 0, 0, 0.1)',
          drawBorder: false
        }
      },
      y: {
        type: 'linear',
        min: 0,
        max: 1,
        grace: 0,
        title: {
          display: true,
          text: 'Lᵢ(t)',
          font: { size: 12, weight: '600' },
          color: '#000000'
        },
        ticks: {
          font: { size: 11, family: "'IBM Plex Mono', monospace" },
          color: '#000000'
        },
        grid: { color: 'rgba(0, 0, 0, 0.1)', drawBorder: false }
      }
    }
  };

  return (
    <div className="tab-panel tab-graph">
      <div className="graph-controls">
        <div className="control-card">
          <div className="control-head">
            <h3>Начальные значения L<sub>i</sub>(0)</h3>
            <button type="button" className="btn-sm" onClick={() => setL(randomizeL())}>Случайные L</button>
          </div>
          <div className="l-grid compact">
            {LS.map((item, i) => (
              <label className="slider-field" key={item.id} title={item.name}>
                <span className="slider-label">
                  <span>{renderSubscriptL(item.id)}</span>
                  <input type="number" step="0.05" min="0" max="1" value={L[i]}
                    onChange={e => updateL(i, parseFloat(e.target.value) || 0)} />
                </span>
              </label>
            ))}
          </div>
        </div>

        <div className="control-card">
          <div className="control-head">
            <h3>Возмущения q<sub>i</sub>(t)</h3>
            <button type="button" className="btn-sm" onClick={() => setQ(randomizeQ())}>Случайные q</button>
          </div>
          {Object.keys(Q_FORMULAS).map(key => (
            <div className="q-block" key={key}>
              <div className="q-head">
                <span className="q-name">{Q_FORMULAS[key].title}</span>
                <span className="q-tag">{Q_FORMULAS[key].desc}</span>
              </div>
              <div className="q-fields">
                {Q_LETTERS[key].map((letter, i) => (
                  <label className="mini-field" key={letter} title={Q_FORMULAS[key].params[letter]}>
                    <span>{letter}</span>
                    <input type="number" step="0.1" value={q[key][i]}
                      onChange={e => updateQ(key, i, parseFloat(e.target.value) || 0)} />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="control-card">
          <h3>Параметры расчёта</h3>
          <div className="calc-row">
            <label className="mini-field grow">
              <span>t<sub>max</sub>, с</span>
              <input type="number" step="0.1" min="0.1" max="1" value={tMax}
                onChange={e => {
                  const v = parseFloat(e.target.value) || 1;
                  setTMax(Math.min(1, Math.max(0.1, v)));
                }} />
            </label>
            <label className="mini-field grow">
              <span>Δt, с</span>
              <input type="number" step="0.001" value={dt}
                onChange={e => setDt(parseFloat(e.target.value) || 0.01)} />
            </label>
          </div>
          <div className="btn-row">
            <button type="button" className="btn-primary" onClick={onCalculate} disabled={loading}>
              {loading ? 'Расчёт…' : 'Рассчитать'}
            </button>
            <button type="button" className="btn-ghost" onClick={onOpenDialog}>
              Выбор графиков
            </button>
            <button type="button" className="btn-ghost" onClick={onRandomize}>
              Рандомизировать всё
            </button>
            <button type="button" className="btn-ghost" onClick={onReset}>
              Сброс
            </button>
          </div>
        </div>
      </div>

      <div className="graph-main">
        <div className="viz-frame">
          <div className="viz-head">
            <h2>Решение системы ОДУ: динамика показателей L<sub>i</sub>(t)</h2>
            <button type="button" className="btn-sm" onClick={onOpenDialog}>Выбор графиков</button>
          </div>
          <div className="chart-wrap large">
            {chartData ? (
              <Line data={chartData} options={options} plugins={[endLabelsPlugin]} />
            ) : (
              <div className="empty-state">
                <p>Нажмите «Рассчитать», чтобы построить график</p>
              </div>
            )}
          </div>
        </div>

        <div className="under-chart">
          <div className="control-card">
            <h3>Параметры интегрирования</h3>
            <div className="info-rows">
              <div className="info-row"><span>Горизонт t<sub>max</sub></span><b>{tMax} с</b></div>
              <div className="info-row"><span>Шаг Δt</span><b>{dt} с</b></div>
              <div className="info-row"><span>Число шагов</span><b>{Math.floor(tMax / dt) + 1}</b></div>
            </div>
          </div>

          {indicators && (
            <div className="control-card">
              <h3>Индекс риска AI</h3>
              <p className="risk-formula">
                AI = N<sub>crit</sub> / n,&nbsp;
                N<sub>crit</sub> = #&#123; i : L<sub>i</sub>(t<sub>max</sub>) &lt; L<sub>i</sub><sup>min</sup> &#125;
              </p>
              <div className="info-rows">
                <div className="info-row"><span>Число показателей n</span><b>{selectedIndices.length}</b></div>
                <div className="info-row">
                  <span>N<sub>crit</sub> (ниже L<sub>i</sub><sup>min</sup>)</span>
                  <b className={indicators.critical ? 'bad' : 'good'}>{indicators.critical}</b>
                </div>
                <div className="info-row"><span>Индекс риска AI</span><b>{indicators.ai.toFixed(4)}</b></div>
                <div className="info-row"><span>Средний L<sub>i</sub>(t<sub>max</sub>)</span><b>{indicators.avg.toFixed(4)}</b></div>
                <div className="info-row"><span>Мин. L<sub>i</sub>(t<sub>max</sub>)</span><b>{indicators.minVal.toFixed(4)}</b></div>
              </div>
              <div className={`status-pill ${indicators.critical === 0 ? 'ok' : 'warn'}`} style={{ marginTop: 12 }}>
                {indicators.critical === 0
                  ? 'Норма (AI = 0)'
                  : indicators.ai < 0.25
                    ? 'Умеренный риск'
                    : indicators.ai < 0.5
                      ? 'Повышенный риск'
                      : 'Высокий риск'}
              </div>
            </div>
          )}

          <div className="control-card wide">
            <h3>Финальные значения и предельные L<sub>i</sub><sup>min</sup></h3>
            {indicators ? (
              <div className="final-grid">
                {selectedIndices.map((i) => {
                  const item = LS[i];
                  const lim = data?.L_min?.[i] ?? 0;
                  const val = indicators.last[i];
                  const below = val < lim;
                  return (
                    <div key={item.id} className={`final-item ${below ? 'crit' : ''}`}>
                      <span className="fi-id">{renderSubscriptL(item.id)}</span>
                      <span className="fi-val">{val.toFixed(3)}</span>
                      <span className="fi-lim">
                        L<sub>min</sub> = {lim.toFixed(2)}
                        {below ? ' · ниже предела' : ''}
                      </span>
                      <span className="fi-name">{item.name}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="muted">Выполните расчёт</p>
            )}
          </div>

          <div className="control-card wide">
            <h3>Текущие параметры возмущений</h3>
            <div className="q-summary">
              {Object.entries(Q_FORMULAS).map(([key, f]) => (
                <div key={key} className="qs-row">
                  <span className="qs-name">{key}</span>
                  <span className="qs-formula">{f.title}</span>
                  <span className="qs-vals">
                    {Q_LETTERS[key].map((letter, i) => (
                      <span key={letter}>{letter}={q[key][i]}</span>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TabFormulas() {
  return (
    <div className="tab-panel tab-formulas">
      <div className="formulas-page">
        <section className="formula-section">
          <h2>Возмущения q<sub>i</sub>(t)</h2>
          <div className="formula-cards">
            {Object.entries(Q_FORMULAS).map(([key, f]) => (
              <div className="formula-card" key={key}>
                <div className="formula-math big">{f.title}</div>
                <div className="formula-meta">{f.desc}</div>
                <dl className="formula-params">
                  {Object.entries(f.params).map(([letter, meaning]) => (
                    <div className="param-row" key={letter}>
                      <dt>{letter}</dt>
                      <dd>{meaning}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </section>

        <section className="formula-section">
          <h2>Динамика показателей</h2>
          <div className="formula-cards">
            {SYSTEM_FORMULAS.map((f, i) => (
              <div className="formula-card" key={i}>
                <div className="formula-math big">{f.latex}</div>
                <div className="formula-meta">{f.note}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="formula-section">
          <h2>Обозначения</h2>
          <dl className="formula-params wide">
            {SYSTEM_SYMBOLS.map(s => (
              <div className="param-row" key={s.sym}>
                <dt>{s.sym}</dt>
                <dd>{s.desc}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="formula-section">
          <h2>Показатели L<sub>i</sub></h2>
          <div className="legend-grid">
            {LS.map(item => (
              <div key={item.id} className="legend-item">
                <b>{renderSubscriptL(item.id)}</b>
                <span>{L_DESCRIPTIONS[item.id] || item.name}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

const BOX_COLORS = [
  { border: '#000000', bg: '#ffffff', text: '#000000' },
  { border: '#000000', bg: '#f5f5f5', text: '#000000' },
  { border: '#333333', bg: '#ffffff', text: '#000000' },
  { border: '#000000', bg: '#fafafa', text: '#111111' },
  { border: '#222222', bg: '#ffffff', text: '#000000' },
  { border: '#000000', bg: '#f0f0f0', text: '#000000' },
];

function FormulaBox({ value, colorIdx = 0, readOnly = false, onChange, step = 0.01, title }) {
  const c = BOX_COLORS[colorIdx % BOX_COLORS.length];
  const display = typeof value === 'number' && Number.isFinite(value)
    ? value.toFixed(2)
    : value;
  return (
    <span className="fbox-wrap" title={title || ''}>
      {readOnly ? (
        <span
          className="fbox"
          style={{ borderColor: c.border, background: c.bg, color: c.text }}
        >
          {display}
        </span>
      ) : (
        <input
          type="number"
          className="fbox fbox-input"
          style={{ borderColor: c.border, background: c.bg, color: c.text }}
          value={value}
          step={step}
          onChange={onChange}
        />
      )}
    </span>
  );
}

function factorLabel(code) {
  if (/^L\d+$/.test(code)) return renderSubscriptL(code);
  if (/^q\d+$/.test(code)) {
    const n = code.slice(1);
    return <>q<sub>{n}</sub>(t)</>;
  }
  return code;
}

function OdeFormulaLine({ idx, L }) {
  const struct = L_ODE_STRUCTURE[idx];
  if (!struct) return null;
  const item = LS[idx];
  const star = L_STAR[idx];
  let colorCounter = 0;
  const nextColor = () => colorCounter++;

  const renderTerm = (term, key) => {
    const coef = term.f != null ? MODEL_F[term.f] : term.coef;
    const ci = nextColor();
    return (
      <span className="fterm" key={key}>
        <FormulaBox value={Number(Number(coef).toFixed(3))} colorIdx={ci} readOnly title={term.f != null ? `f${term.f}` : 'коэффициент'} />
        {term.factors.map((fac, fi) => (
          <span key={fi} className="fterm-fac">
            <span className="fop">×</span>
            {/^L\d+$/.test(fac) ? (
              <>
                {factorLabel(fac)}
                <span className="fop">(</span>
                <FormulaBox
                  value={L[parseInt(fac.slice(1), 10) - 1]}
                  colorIdx={ci}
                  readOnly
                  title={`${fac}(0)`}
                />
                <span className="fop">)</span>
              </>
            ) : (
              factorLabel(fac)
            )}
          </span>
        ))}
      </span>
    );
  };

  const gm = struct.growthMod;
  const modColor = nextColor();

  return (
    <div className="ode-formula-block">
      <div className="ode-line">
        <span className="ode-lhs">
          d{renderSubscriptL(item.id)}/dt
        </span>
        <span className="fop">=</span>
        <span className="fop">(1/{star}) ·</span>
        <span className="fparen">(</span>
      </div>
      <div className="ode-line indent">
        <span className="fparen">(</span>
        {struct.growth.map((t, i) => (
          <span key={i}>
            {i > 0 && <span className="fop"> + </span>}
            {renderTerm(t, `g${i}`)}
          </span>
        ))}
        <span className="fparen">)</span>
        <span className="fop"> × </span>
        <span className="fparen">(</span>
        <FormulaBox value={gm.base} colorIdx={modColor} readOnly title="база роста" />
        <span className="fop"> + </span>
        <FormulaBox value={gm.qCoef} colorIdx={modColor} readOnly title="коэф. q" />
        <span className="fop"> × q<sub>{gm.q}</sub>(t)</span>
        {gm.qExtra != null && (
          <>
            <span className="fop"> + q<sub>{gm.qExtra}</sub>(t)</span>
          </>
        )}
        <span className="fparen">)</span>
      </div>
      <div className="ode-line indent">
        <span className="fop">− soft({renderSubscriptL(item.id)}) · </span>
        <span className="fparen">(</span>
        {struct.decay.map((t, i) => (
          <span key={i}>
            {i > 0 && <span className="fop"> + </span>}
            {renderTerm(t, `d${i}`)}
          </span>
        ))}
        <span className="fparen">)</span>
      </div>
    </div>
  );
}

function TabParams({ L, setL, q, setQ, onRandomize }) {
  const updateL = (i, v) => setL(prev => prev.map((x, k) => k === i ? v : x));
  const updateQ = (key, i, v) => setQ(prev => ({
    ...prev, [key]: prev[key].map((x, k) => k === i ? v : x)
  }));

  return (
    <div className="tab-panel tab-params">
      <div className="params-toolbar">
        <button type="button" className="btn-primary" onClick={onRandomize}>
          Случайные значения для всех
        </button>
        <button type="button" className="btn-ghost" onClick={() => setL(randomizeL())}>
          Только L<sub>i</sub>
        </button>
        <button type="button" className="btn-ghost" onClick={() => setQ(randomizeQ())}>
          Только q<sub>i</sub>
        </button>
      </div>

      <section className="params-section">
        <h2>Показатели L<sub>i</sub> — формулы ОДУ</h2>
        <p className="params-hint">
          В квадратиках — коэффициенты модели и текущие значения связанных показателей.
        </p>
        <div className="formula-ode-list">
          {LS.map((item, i) => (
            <div className="formula-input-card ode-card" key={item.id}>
              <div className="fic-header">
                <span className="fic-id">{renderSubscriptL(item.id)}</span>
                <span className="fic-desc">{item.name}</span>
                <span className="fic-l0">
                  {renderSubscriptL(item.id)}(0) =
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    max="1"
                    className="fic-value-input"
                    value={L[i]}
                    onChange={e => updateL(i, parseFloat(e.target.value) || 0)}
                  />
                </span>
              </div>
              <OdeFormulaLine idx={i} L={L} />
              <p className="fic-full-desc">{L_DESCRIPTIONS[item.id] || item.name}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="params-section">
        <h2>Возмущения q<sub>i</sub>(t)</h2>
        <div className="formula-input-grid">
          {Object.entries(Q_FORMULAS).map(([key, f]) => (
            <div className="formula-input-card" key={key}>
              <div className="fic-header">
                <span className="fic-id">{key}</span>
                <span className="fic-desc">{f.desc}</span>
              </div>
              <div className="fic-formula q-inline-formula">
                <span className="q-formula-parts">
                  {key === 'q1' || key === 'q2' ? (
                    <>
                      q<sub>{key.slice(1)}</sub>(t) =
                      <FormulaBox value={q[key][0]} colorIdx={0} onChange={e => updateQ(key, 0, parseFloat(e.target.value) || 0)} title="a" />
                      <span className="fop"> + </span>
                      <FormulaBox value={q[key][1]} colorIdx={1} onChange={e => updateQ(key, 1, parseFloat(e.target.value) || 0)} title="b" />
                      <span className="fop"> · sin(</span>
                      <FormulaBox value={q[key][2]} colorIdx={2} onChange={e => updateQ(key, 2, parseFloat(e.target.value) || 0)} title="c" />
                      <span className="fop"> · t + </span>
                      <FormulaBox value={q[key][3]} colorIdx={3} onChange={e => updateQ(key, 3, parseFloat(e.target.value) || 0)} title="d" />
                      <span className="fop">)</span>
                    </>
                  ) : key === 'q3' ? (
                    <>
                      q<sub>3</sub>(t) =
                      <FormulaBox value={q[key][0]} colorIdx={0} onChange={e => updateQ(key, 0, parseFloat(e.target.value) || 0)} title="a" />
                      <span className="fop"> · t + </span>
                      <FormulaBox value={q[key][1]} colorIdx={1} onChange={e => updateQ(key, 1, parseFloat(e.target.value) || 0)} title="b" />
                    </>
                  ) : key === 'q4' ? (
                    <>
                      q<sub>4</sub>(t) =
                      <FormulaBox value={q[key][0]} colorIdx={0} onChange={e => updateQ(key, 0, parseFloat(e.target.value) || 0)} title="a" />
                      <span className="fop"> · t² + </span>
                      <FormulaBox value={q[key][1]} colorIdx={1} onChange={e => updateQ(key, 1, parseFloat(e.target.value) || 0)} title="b" />
                      <span className="fop"> · t + </span>
                      <FormulaBox value={q[key][2]} colorIdx={2} onChange={e => updateQ(key, 2, parseFloat(e.target.value) || 0)} title="c" />
                    </>
                  ) : (
                    <>
                      q<sub>5</sub>(t) =
                      <FormulaBox value={q[key][0]} colorIdx={0} onChange={e => updateQ(key, 0, parseFloat(e.target.value) || 0)} title="a" />
                      <span className="fop"> · √t + </span>
                      <FormulaBox value={q[key][1]} colorIdx={1} onChange={e => updateQ(key, 1, parseFloat(e.target.value) || 0)} title="b" />
                    </>
                  )}
                </span>
              </div>
              <div className="fic-inputs">
                {Q_LETTERS[key].map((letter) => (
                  <div className="fic-field" key={letter}>
                    <span className="fic-letter">{letter}</span>
                    <span className="fic-hint">{f.params[letter]}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function TabRadar({ data, tMax, selectedIndices }) {
  if (!data) {
    return (
      <div className="tab-panel">
        <div className="empty-state">
          <p>Сначала выполните расчёт на вкладке «График»</p>
        </div>
      </div>
    );
  }

  const radarOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 400 },
    plugins: {
      legend: {
        position: 'bottom',
        labels: { font: { size: 12, weight: '500', family: "'IBM Plex Mono', monospace" }, boxWidth: 10, color: '#000000' }
      }
    },
    scales: {
      r: {
        beginAtZero: true,
        max: 1.0,
        ticks: { stepSize: 0.25, font: { size: 9, family: "'IBM Plex Mono', monospace" }, color: '#000000', backdropColor: 'transparent' },
        pointLabels: { font: { size: 12, weight: '500', family: "'IBM Plex Mono', monospace" }, color: '#000000' },
        grid: { color: 'rgba(0, 0, 0, 0.12)' },
        angleLines: { color: 'rgba(0, 0, 0, 0.12)' }
      }
    }
  };

  return (
    <div className="tab-panel tab-radar">
      <div className="viz-head">
        <h2>Лепестковые диаграммы (срезы состояния)</h2>
        <span className="viz-sub">профиль L<sub>i</sub> в выбранные моменты времени</span>
      </div>
      <div className="radar-grid full">
        {[0, 0.25, 0.5, 0.75, 1.0].map((f, idx) => {
          const targetT = f * tMax;
          let i = data.t.findIndex(v => v >= targetT - 1e-9);
          if (i === -1) i = data.t.length - 1;
          const chartData = {
            labels: selectedIndices.map(j => toSubscriptCode(LS[j].id)),
            datasets: [
              {
                label: 'Lᵢ(t)',
                data: selectedIndices.map(j => data.L[i][j]),
                borderColor: '#000000',
                backgroundColor: 'rgba(0, 0, 0, 0.14)',
                borderWidth: 2,
                borderDash: [],
                pointBackgroundColor: '#000000',
                pointRadius: 2.5
              },
              {
                label: 'Минимум',
                data: selectedIndices.map(j => data.L_min[j]),
                borderColor: '#000000',
                backgroundColor: 'rgba(0, 0, 0, 0.06)',
                borderWidth: 2,
                borderDash: [],
                pointRadius: 0
              }
            ]
          };
          return (
            <div className="radar-card" key={idx}>
              <h3>t = {data.t[i].toFixed(2)} с</h3>
              <div className="radar-wrap"><Radar data={chartData} options={radarOptions} /></div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState('graph');
  const [L, setL] = useState(LS.map(i => i.def));
  const [q, setQ] = useState(PRESETS[0].q);
  const [tMax, setTMax] = useState(1.0);
  const [dt, setDt] = useState(0.01);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);
  const [status, setStatus] = useState({ text: '', cls: '' });
  const [selectedIndices, setSelectedIndices] = useState(LS.map((_, i) => i));
  const [dialogOpen, setDialogOpen] = useState(false);

  const runCalculate = useCallback(async () => {
    setLoading(true);
    setStatus({ text: 'расчёт…', cls: '' });
    await new Promise(r => setTimeout(r, 30));
    try {
      const tmax = Math.min(1, Math.max(0.1, tMax));
      const result = solve(L, q, tmax, dt);
      setData({ ok: true, ...result });
      setStatus({ text: 'готово', cls: 'ok' });
    } catch (e) {
      setStatus({ text: 'ошибка', cls: 'err' });
    } finally {
      setLoading(false);
    }
  }, [L, q, tMax, dt]);

  const reset = () => {
    setL(LS.map(i => i.def));
    setQ(JSON.parse(JSON.stringify(PRESETS[0].q)));
    setTMax(1.0);
    setDt(0.01);
    setSelectedIndices(LS.map((_, i) => i));
    setData(null);
  };

  const randomizeAll = () => {
    setL(randomizeL());
    setQ(randomizeQ());
  };

  useEffect(() => { runCalculate(); /* eslint-disable-next-line */ }, []);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <h1>Моделирование характеристик хранилища данных</h1>
          <p>Системная динамика · 14 показателей · 5 возмущений · горизонт 1 с</p>
        </div>
        <div className="header-right">
          <div className={`header-status ${status.cls}`}>
            <span className="status-dot" />
            {status.text || 'ожидание'}
          </div>
        </div>
      </header>

      <nav className="tabs-nav">
        {TABS.map(t => (
          <button
            key={t.id}
            type="button"
            className={`tab-btn ${tab === t.id ? 'active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="tab-content">
        {tab === 'graph' && (
          <TabGraph
            L={L} setL={setL} q={q} setQ={setQ}
            tMax={tMax} setTMax={setTMax} dt={dt} setDt={setDt}
            data={data} loading={loading}
            onCalculate={runCalculate}
            onRandomize={randomizeAll}
            onReset={reset}
            selectedIndices={selectedIndices}
            onOpenDialog={() => setDialogOpen(true)}
          />
        )}
        {tab === 'formulas' && <TabFormulas />}
        {tab === 'params' && (
          <TabParams L={L} setL={setL} q={q} setQ={setQ} onRandomize={randomizeAll} />
        )}
        {tab === 'radar' && (
          <TabRadar data={data} tMax={tMax} selectedIndices={selectedIndices} />
        )}
      </main>

      <SeriesSelectDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        selectedIndices={selectedIndices}
        setSelectedIndices={setSelectedIndices}
      />
    </div>
  );
}