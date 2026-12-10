import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { invokeCommand, isTauriRuntime } from '../../core/ipc/tauri-ipc';

interface SqlQueryResult {
  readonly columns: string[];
  readonly rows: string[][];
  /** True when rows were left out because of the row or size limit. */
  readonly truncated: boolean;
}

@Component({
  selector: 'app-sql-console',
  imports: [TranslocoPipe],
  templateUrl: './sql-console.page.html',
})
export class SqlConsolePage {
  private readonly transloco = inject(TranslocoService);

  protected readonly language = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });

  protected readonly sql = signal('SELECT slug, name FROM species LIMIT 20');
  protected readonly columns = signal<string[]>([]);
  protected readonly rows = signal<string[][]>([]);
  protected readonly truncated = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly running = signal(false);

  protected async run(): Promise<void> {
    if (!isTauriRuntime()) {
      this.error.set('Desktop runtime required');
      return;
    }
    this.running.set(true);
    this.error.set(null);
    try {
      const result = await invokeCommand<SqlQueryResult>('run_sql_query', {
        sql: this.sql(),
      });
      this.columns.set(result.columns);
      this.rows.set(result.rows);
      this.truncated.set(result.truncated);
    } catch (error) {
      this.error.set(String(error));
      this.columns.set([]);
      this.rows.set([]);
      this.truncated.set(false);
    } finally {
      this.running.set(false);
    }
  }
}
