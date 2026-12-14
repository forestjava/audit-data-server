// ЛВ-113: просмотр собранных данных. #/ - список баз, #/<код базы> - последний снимок базы.
// API берётся с того же адреса /api: в Docker его проксирует nginx (nginx.conf), локально - Vite (vite.config.ts).
// UI Kit: Mantine (https://mantine.dev).
import '@mantine/core/styles.css';
import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Alert, Anchor, Badge, Button, Center, Container, Group, Loader, MantineProvider, Paper, Stack, Table, Text, Title,
} from '@mantine/core';
import type { BaseSummary, Snapshot } from '../backend/types.ts';

const CATALOGS: Record<string, string> = {
  employees: 'Сотрудники',
  counterparties: 'Контрагенты',
  warehouses: 'Склады',
  fixedAssets: 'Основные средства',
};
const COLLAPSE_AFTER = 12; // every table and list longer than this is folded under "Далее..."

const num = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
const month = (m: string) => `${m.slice(5, 7)}.${m.slice(0, 4)}`; // yyyy-MM -> MM.yyyy
const dateTime = (s: string) => s.replace('T', ' '); // yyyy-MM-ddTHH:mm:ss -> yyyy-MM-dd HH:mm:ss

function useJson<T>(url: string) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  useEffect(() => {
    fetch(url)
      .then(async (r) => setState(r.ok ? { data: await r.json() } : { error: `${r.status}: ${await r.text()}` }))
      .catch((e) => setState({ error: String(e) }));
  }, [url]);
  return state;
}

function Loading<T>({ state, children }: { state: { data?: T; error?: string }; children: (data: T) => ReactNode }) {
  if (state.error) return <Alert color="red" title="Ошибка загрузки">{state.error}</Alert>;
  if (!state.data) return <Center py="xl"><Loader /></Center>;
  return children(state.data);
}

const Num = ({ value }: { value: number }) => <Table.Td ta="right" style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{value ? num(value) : ''}</Table.Td>;

// "Далее..." / "Свернуть" under a folded list.
function MoreButton({ total, all, toggle }: { total: number; all: boolean; toggle: () => void }) {
  if (total <= COLLAPSE_AFTER) return null;
  return (
    <Group>
      <Button variant="subtle" size="compact-sm" onClick={toggle}>
        {all ? 'Свернуть' : `Далее... (ещё ${total - COLLAPSE_AFTER})`}
      </Button>
    </Group>
  );
}

// A table whose body is folded after COLLAPSE_AFTER rows.
function DataTable({ head, rows }: { head: ReactNode[]; rows: ReactNode[][] }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return <Text c="dimmed">Нет данных.</Text>;
  const shown = all ? rows : rows.slice(0, COLLAPSE_AFTER);
  return (
    <Stack gap="xs">
      <Table.ScrollContainer minWidth={0}>
        <Table striped highlightOnHover withTableBorder withColumnBorders verticalSpacing={6} w="auto">
          <Table.Thead>
            <Table.Tr>{head.map((h, i) => <Table.Th key={i} style={{ verticalAlign: 'top' }}>{h}</Table.Th>)}</Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {shown.map((row, i) => (
              <Table.Tr key={i}>
                {row.map((cell, j) => (typeof cell === 'number' ? <Num key={j} value={cell} /> : <Table.Td key={j}>{cell}</Table.Td>))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      <MoreButton total={rows.length} all={all} toggle={() => setAll(!all)} />
    </Stack>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Paper withBorder radius="md" p="md">
      <Title order={3} size="h4">{title}</Title>
      {hint && <Text size="sm" c="dimmed" mt={2}>{hint}</Text>}
      <div style={{ marginTop: 12 }}>{children}</div>
    </Paper>
  );
}

function OrgName({ name, inn }: { name: string; inn?: string }) {
  return (
    <div>
      <Text size="sm" fw={500} lh={1.3}>{name}</Text>
      {inn && <Text size="xs" c="dimmed">ИНН {inn}</Text>}
    </div>
  );
}

// Organizations of a base in a cell, folded after COLLAPSE_AFTER.
function OrgList({ orgs }: { orgs: { name: string; inn: string }[] }) {
  const [all, setAll] = useState(false);
  return (
    <Stack gap={6}>
      {(all ? orgs : orgs.slice(0, COLLAPSE_AFTER)).map((o, i) => <OrgName key={i} {...o} />)}
      <MoreButton total={orgs.length} all={all} toggle={() => setAll(!all)} />
    </Stack>
  );
}

function BaseList() {
  const state = useJson<BaseSummary[]>('/api/bases');
  return (
    <Loading state={state}>
      {(bases) => (
        <DataTable
         
          head={['ID', 'Конфигурация', 'Версия', 'Дата сбора', 'Организации', 'Документов', 'Не проведено']}
          rows={bases.map((b) => [
            <Anchor href={`#/${encodeURIComponent(b.code)}`} fw={500}>{b.code}</Anchor>,
            b.configTitle,
            <Text size="sm" style={{ whiteSpace: 'nowrap' }}>{b.configVersion}</Text>,
            <Text size="sm" style={{ whiteSpace: 'nowrap' }}>{dateTime(b.collectedAt)}</Text>,
            <OrgList orgs={b.organizations} />,
            b.documents,
            b.unposted,
          ])}
        />
      )}
    </Loading>
  );
}

function BasePage({ code }: { code: string }) {
  const state = useJson<Snapshot>(`/api/bases/${encodeURIComponent(code)}`);
  return (
    <Stack>
      <Anchor href="#/" size="sm">← Все базы</Anchor>
      <Title order={2}>{code}</Title>
      <Loading state={state}>{(s) => <SnapshotView s={s} />}</Loading>
    </Stack>
  );
}

// Organizations as columns: [key, header] in the order of the snapshot's list; "" - documents without an organization.
function orgColumns(s: Snapshot, keys: Iterable<string>) {
  const used = new Set(keys);
  const cols: [string, ReactNode][] = s.organizations.filter((o) => used.has(o.key)).map((o) => [o.key, <OrgName name={o.name} inn={o.inn} />]);
  for (const k of used) if (!cols.some(([key]) => key === k)) cols.push([k, <OrgName name={k ? 'Неизвестная организация' : 'Без организации'} />]);
  return cols;
}

// Pivot: a row per rowKey (labelled by one or more leading cells), a column per organization, plus a total column.
function pivot(s: Snapshot, items: { row: string; org: string; value: number }[], rowOrder: string[], rowLabel: (r: string) => ReactNode[]) {
  const cells = new Map<string, number>();
  for (const it of items) if (it.value) cells.set(`${it.row}|${it.org}`, (cells.get(`${it.row}|${it.org}`) ?? 0) + it.value);
  const cols = orgColumns(s, [...cells.keys()].map((k) => k.slice(k.lastIndexOf('|') + 1)));
  const rows = rowOrder
    .map((r) => {
      const values = cols.map(([org]) => cells.get(`${r}|${org}`) ?? 0);
      return [...rowLabel(r), ...values, values.reduce((a, v) => a + v, 0)];
    })
    .filter((row) => row.at(-1) !== 0);
  return { head: [...cols.map(([, h]) => h), 'Итого'], rows };
}

function SnapshotView({ s }: { s: Snapshot }) {
  const ind = s.indicators;
  const orgNames = new Map(s.organizations.map((o) => [o.key, o.name]));
  const orgName = (key: string) => orgNames.get(key) ?? (key ? key : 'Без организации');
  // Documents in a cell: posted + unposted, without those marked for deletion.
  const docItems = (rowOf: (r: Snapshot['indicators']['documentsByMonth'][number]) => string) =>
    ind.documentsByMonth.map((r) => ({ row: rowOf(r), org: r.org, value: r.posted + r.unposted }));

  const months = [...new Set(ind.documentsByMonth.map((r) => r.month))].sort().reverse();
  const byMonth = pivot(s, docItems((r) => r.month), months, (m) => [month(m)]);
  const sections = [...new Set(ind.documentsByMonth.map((r) => r.section))];
  const bySection = pivot(s, docItems((r) => r.section), sections, (x) => [x]);
  // Cost accounts: a row per month (newest first) and account.
  const costKeys = [...new Set(ind.costAccounts.map((r) => `${r.month}|${r.account}`))].sort((a, b) => {
    const [ma, aa] = a.split('|'), [mb, ab] = b.split('|');
    return mb.localeCompare(ma) || aa.localeCompare(ab);
  });
  const costs = pivot(s, ind.costAccounts.map((r) => ({ row: `${r.month}|${r.account}`, org: r.org, value: r.debit })), costKeys, (k) => {
    const [m, a] = k.split('|');
    return [month(m), <Text fw={500} size="sm">{a}</Text>];
  });

  return (
    <Stack gap="lg">
      <Group gap="xs">
        <Badge tt="none" variant="light" size="lg">{s.base.configTitle}</Badge>
        <Badge tt="none" variant="light" color="gray" size="lg">версия {s.base.configVersion}</Badge>
        <Badge tt="none" variant="light" color="gray" size="lg">платформа {s.base.platformVersion}</Badge>
        <Badge tt="none" variant="light" color="teal" size="lg">собрано {dateTime(s.collectedAt)}</Badge>
        <Badge tt="none" variant="outline" color="gray" size="lg">агент {s.agentVersion}</Badge>
      </Group>

      <Section title="Документы по периодам" hint="Проведённые и непроведённые, без помеченных на удаление.">
        <DataTable head={['Месяц', ...byMonth.head]} rows={byMonth.rows} />
      </Section>

      <Section title="Документы по разделам" hint="Проведённые и непроведённые, без помеченных на удаление.">
        <DataTable head={['Раздел', ...bySection.head]} rows={bySection.rows} />
      </Section>

      <Section title="Ручные операции">
        <DataTable
         
          head={['Месяц', 'Организация', 'Что', 'Вид документа', 'Количество']}
          rows={[...ind.manualOperations].sort((a, b) => b.month.localeCompare(a.month)).map((r) => [
            month(r.month),
            orgName(r.org),
            r.kind === 'manualEntry' ? 'Операция, введённая вручную' : 'Ручная корректировка проводок',
            r.typeTitle,
            r.count,
          ])}
        />
      </Section>

      <Section title="Справочники">
        <DataTable
          head={['Справочник', 'Количество элементов', 'Помечено на удаление']}
          rows={Object.entries(ind.catalogs ?? {}).map(([kind, c]) => [CATALOGS[kind] ?? kind, c.total, c.deleted])}
        />
      </Section>

      <Section title="Остатки на затратных счетах" hint="Сальдо дебетовое конечное на конец месяца, ненулевые остатки.">
        <DataTable head={['Месяц', 'Счёт', ...costs.head]} rows={costs.rows} />
      </Section>

      <Section title="Регламентированная отчётность">
        <DataTable
         
          head={['Конец периода', 'Организация', 'Отчёт', 'Документов']}
          rows={[...ind.regulatedReports].sort((a, b) => b.periodMonth.localeCompare(a.periodMonth)).map((r) => [
            month(r.periodMonth),
            orgName(r.org),
            r.name || r.source,
            r.count,
          ])}
        />
      </Section>
    </Stack>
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
  return (
    <MantineProvider>
      <Container size="xl" py="lg">
        <Group mb="lg">
          <Anchor href="#/" underline="never" c="inherit"><Title order={1} size="h2">Аудит баз 1С</Title></Anchor>
        </Group>
        {code ? <BasePage key={code} code={code} /> : <BaseList />}
      </Container>
    </MantineProvider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
