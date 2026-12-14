// ЛВ-113: просмотр собранных данных. #/ - список баз, #/<код базы> - последний снимок базы.
// API берётся с того же адреса /api: в Docker его проксирует nginx (nginx.conf), локально - Vite (vite.config.ts).
import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { BaseSummary, Snapshot } from '../backend/types.ts';

const CATALOGS: Record<string, string> = {
  employees: 'Сотрудники',
  counterparties: 'Контрагенты',
  warehouses: 'Склады',
  fixedAssets: 'Основные средства',
};

const num = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
const month = (m: string) => `${m.slice(5, 7)}.${m.slice(0, 4)}`; // yyyy-MM... -> MM.yyyy
const byMonthDesc = <T,>(rows: T[], key: (r: T) => string) => [...rows].sort((a, b) => key(b).localeCompare(key(a)));

function useJson<T>(url: string) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  useEffect(() => {
    fetch(url)
      .then(async (r) => setState(r.ok ? { data: await r.json() } : { error: `${r.status}: ${await r.text()}` }))
      .catch((e) => setState({ error: String(e) }));
  }, [url]);
  return state;
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  if (!rows.length) return <p className="muted">Нет данных.</p>;
  return (
    <table>
      <thead>
        <tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((cell, j) =>
              typeof cell === 'number' ? <td key={j} className="num">{num(cell)}</td> : <td key={j}>{cell}</td>,
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function BaseList() {
  const { data, error } = useJson<BaseSummary[]>('/api/bases');
  return (
    <>
      <h1>Аудит баз 1С</h1>
      {error ? <p className="error">{error}</p> : !data ? <p>Загрузка...</p> : (
        <Table
          head={['База', 'Организации', 'Получено', 'Документов', 'Не проведено', 'Ручных операций', 'Остатков на затратных счетах', 'Регл. отчётов', 'Ошибок агента']}
          rows={data.map((b) => [
            <a href={`#/${encodeURIComponent(b.code)}`}>{b.code}</a>,
            b.organizations.map((o) => `${o.name} (ИНН ${o.inn})`).join(', '),
            new Date(b.receivedAt).toLocaleString('ru-RU'),
            b.documents,
            b.unposted,
            b.manualOperations,
            b.costAccounts,
            b.regulatedReports,
            b.errors,
          ])}
        />
      )}
    </>
  );
}

function BasePage({ code }: { code: string }) {
  const { data, error } = useJson<Snapshot>(`/api/bases/${encodeURIComponent(code)}`);
  return (
    <>
      <a href="#/">← Все базы</a>
      <h1>{code}</h1>
      {error ? <p className="error">{error}</p> : !data ? <p>Загрузка...</p> : <SnapshotView s={data} />}
    </>
  );
}

function SnapshotView({ s }: { s: Snapshot }) {
  const ind = s.indicators;
  const orgs = new Map(s.organizations.map((o) => [o.key, o.inn ? `${o.name} (ИНН ${o.inn})` : o.name]));
  const org = (key: string) => orgs.get(key) ?? key;

  // Documents: a row per month and organization, a column per section, a cell "posted / unposted / deleted".
  const sections = [...new Set(ind.documentsByMonth.map((r) => r.section))];
  const docs = new Map<string, Record<string, number[]>>();
  for (const r of ind.documentsByMonth) {
    const row = docs.get(`${r.month}|${r.org}`) ?? {};
    const cell = (row[r.section] ??= [0, 0, 0]);
    cell[0] += r.posted;
    cell[1] += r.unposted;
    cell[2] += r.deleted;
    docs.set(`${r.month}|${r.org}`, row);
  }
  const docRows = byMonthDesc([...docs], ([key]) => key).map(([key, row]) => {
    const [m, o] = key.split('|');
    return [month(m), org(o), ...sections.map((sec) => row[sec]?.map(num).join(' / '))];
  });

  return (
    <>
      <p>
        {s.base.configTitle} {s.base.configVersion}, платформа {s.base.platformVersion}. Период {month(s.period.from)} - {month(s.period.to)}.
        Собрано {s.collectedAt.replace('T', ' ')} по времени базы, агент {s.agentVersion}.
      </p>

      <h2>1. Документы по разделам и месяцам</h2>
      <p className="muted">В ячейке: проведено / не проведено / помечено на удаление.</p>
      <Table head={['Месяц', 'Организация', ...sections]} rows={docRows} />

      <h2>2. Ручные операции</h2>
      <Table
        head={['Месяц', 'Организация', 'Что', 'Вид документа', 'Количество']}
        rows={byMonthDesc(ind.manualOperations, (r) => r.month).map((r) => [
          month(r.month),
          org(r.org),
          r.kind === 'manualEntry' ? 'Операция, введённая вручную' : 'Ручная корректировка проводок',
          r.typeTitle,
          r.count,
        ])}
      />

      <h2>3. Справочники</h2>
      <Table
        head={['Справочник', 'Всего', 'Действующих', 'Помечено на удаление', 'В архиве']}
        rows={Object.entries(ind.catalogs ?? {}).map(([kind, c]) => [CATALOGS[kind] ?? kind, c.total, c.active, c.deleted, c.archived])}
      />

      <h2>4. Остатки на затратных счетах на конец месяца</h2>
      <Table
        head={['Месяц', 'Организация', 'Счёт', 'Дт', 'Кт']}
        rows={byMonthDesc(ind.costAccounts, (r) => r.month).map((r) => [month(r.month), org(r.org), r.account, r.debit, r.credit])}
      />

      <h2>5. Регламентированная отчётность</h2>
      <Table
        head={['Конец периода', 'Организация', 'Отчёт', 'Документов']}
        rows={byMonthDesc(ind.regulatedReports, (r) => r.periodMonth).map((r) => [month(r.periodMonth), org(r.org), r.name || r.source, r.count])}
      />

      <h2>6. Ошибки агента</h2>
      <Table head={['Показатель', 'Объект', 'Ошибка']} rows={s.errors.map((e) => [e.indicator, e.object, e.message])} />
    </>
  );
}

function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onChange = () => setHash(location.hash);
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);
  const code = hash.startsWith('#/') ? decodeURIComponent(hash.slice(2)) : '';
  return code ? <BasePage key={code} code={code} /> : <BaseList />;
}

createRoot(document.getElementById('root')!).render(<App />);
