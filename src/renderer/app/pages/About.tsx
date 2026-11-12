import { PageHead, useLoad } from '../components';

interface Info {
  version: string;
  electron: string;
  chromium: string;
  domains: number;
  curated: number;
  list: { available: boolean; total: number; builtAt: string };
}

export function AboutPage() {
  const { data } = useLoad<Info>('app:info');
  return (
    <>
      <PageHead title="About Focus Browser" subtitle="Browse with intention. Stay focused. Protect your digital wellbeing. Own your data." />
      <section className="card">
        <table className="table">
          <tbody>
            <tr><td>Version</td><td className="num">{data?.version}</td></tr>
            <tr><td>Engine</td><td className="num">Chromium {data?.chromium} (Electron {data?.electron})</td></tr>
            <tr><td>Website categories</td><td className="num">
              {data?.domains.toLocaleString()} domains ({data?.curated.toLocaleString()} curated
              {data?.list.available ? ` + ${data.list.total.toLocaleString()} from the UT1 lists` : ''})
            </td></tr>
          </tbody>
        </table>
        <p className="faint" style={{ fontSize: 12.5 }}>
          Focus Browser is built on Electron, which embeds the Chromium engine. Website blocking and screen-time tracking run inside the
          browser, so they don't apply to other browsers installed on this computer.
        </p>
      </section>
      <section className="card" style={{ marginTop: 16 }}>
        <h2 className="section">Data sources &amp; licences</h2>
        <p className="muted" style={{ fontSize: 13, margin: 0 }}>
          Website categories include data adapted from the <strong>UT1 blacklists</strong> by Fabrice Prigent, Université Toulouse Capitole
          (dsi.ut-capitole.fr/blacklists), licensed under <strong>CC BY-SA 4.0</strong>. The adapted category database is distributed under the
          same licence. Selected categories only, mapped to Focus Browser categories{data?.list.builtAt ? `; built ${new Date(data.list.builtAt).toLocaleDateString()}` : ''}.
        </p>
      </section>
    </>
  );
}
