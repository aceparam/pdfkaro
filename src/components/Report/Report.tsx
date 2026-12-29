import { addedLabel, removedLabel, reportMoreSentence, type ReportRow, type ReportView } from '../../widget/report';
import styles from './Report.module.css';

type Props = {
  report: ReportView;
  /** The names of the files a report on two files counts as the first and the second. Only the page knows them. */
  files?: string[];
};

type Group = { heading?: string; sentences: string[]; entries: Extract<ReportRow, { kind: 'entry' }>[] };

/** Rows under the heading before them: one group each. */
function grouped(rows: readonly ReportRow[]): Group[] {
  const groups: Group[] = [];
  for (const row of rows) {
    if (row.kind === 'heading' || groups.length === 0) groups.push({ sentences: [], entries: [] });
    const group = groups.at(-1)!;
    if (row.kind === 'heading') group.heading = row.text;
    else if (row.kind === 'sentence') group.sentences.push(row.text);
    else group.entries.push(row);
  }
  return groups;
}

/** A value, struck through when it was removed and underlined when it was added; the label beside it says so in words. */
function Value({ label, value }: { label: string; value: string }) {
  if (label === removedLabel) return <del>{value}</del>;
  if (label === addedLabel) return <ins>{value}</ins>;
  return value;
}

/**
 * What a job found, as words on the page (add-text-tools): headings, and a description list under each. The words are
 * read back from the text file the visitor can download, so the two never differ. Everything is plain text to React.
 */
export function Report({ report, files }: Props) {
  const named = files && files.length === 2 ? files : undefined;
  return (
    <div className={styles.report}>
      {named ? (
        <dl className={styles.list}>
          <div>
            <dt>First file</dt>
            <dd>{named[0]}</dd>
          </div>
          <div>
            <dt>Second file</dt>
            <dd>{named[1]}</dd>
          </div>
        </dl>
      ) : null}
      {grouped(report.rows).map((group, index) => (
        <div key={index} className={styles.group}>
          {group.heading ? <h3 className={styles.heading}>{group.heading}</h3> : null}
          {group.sentences.map((sentence, at) => (
            <p key={at}>{sentence}</p>
          ))}
          {group.entries.length > 0 ? (
            <dl className={styles.list}>
              {group.entries.map((entry, at) => (
                <div key={at}>
                  <dt>{entry.label}</dt>
                  {entry.values.map((value, place) => (
                    <dd key={place}>
                      <Value label={entry.label} value={value} />
                    </dd>
                  ))}
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      ))}
      {report.more ? <p>{reportMoreSentence}</p> : null}
    </div>
  );
}
