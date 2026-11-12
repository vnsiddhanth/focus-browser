import { PageHead, useLoad } from '../components';

export function AboutPage() {
  const { data } = useLoad<{ version: string; electron: string; chromium: string; node: string; domains: number }>('app:info');
  return (
    <>
      <PageHead title="About Focus Browser" subtitle="Browse with intention. Stay focused. Protect your digital wellbeing. Own your data." />
      <section className="card">
        <table className="table">
          <tbody>
            <tr><td>Version</td><td className="num">{data?.version}</td></tr>
            <tr><td>Engine</td><td className="num">Chromium {data?.chromium} (Electron {data?.electron})</td></tr>
            <tr><td>Classification database</td><td className="num">{data?.domains.toLocaleString()} domains</td></tr>
          </tbody>
        </table>
        <p className="faint" style={{ fontSize: 12.5 }}>
          Focus Browser is built on Electron, which embeds the Chromium engine. Website blocking and screen-time tracking run inside the
          browser, so they don't apply to other browsers installed on this computer.
        </p>
      </section>
    </>
  );
}
