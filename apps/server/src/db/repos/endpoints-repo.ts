import type { DatabaseSync } from 'node:sqlite';
import type {
  EndpointAction,
  EndpointBinding,
  HttpMethod,
  UpsertEndpointBindingInput,
} from '@stockbit-controller/shared';

interface EndpointBindingRow {
  action: EndpointAction;
  host: string;
  method: HttpMethod;
  url_template: string;
  required_headers_json: string;
  body_template_json: string | null;
  response_path_hints_json: string;
  sample_status: number | null;
  verified_at: string | null;
  notes: string;
  updated_at: string;
}

export class EndpointsRepo {
  constructor(private readonly db: DatabaseSync) {}

  list(): EndpointBinding[] {
    const rows = this.db
      .prepare(`SELECT * FROM endpoint_bindings ORDER BY action ASC`)
      .all() as unknown as EndpointBindingRow[];
    return rows.map((row) => this.mapRow(row));
  }

  getByAction(action: EndpointAction): EndpointBinding | null {
    const row = this.db
      .prepare(`SELECT * FROM endpoint_bindings WHERE action = ?`)
      .get(action) as unknown as EndpointBindingRow | undefined;
    return row ? this.mapRow(row) : null;
  }

  upsert(
    action: EndpointAction,
    input: UpsertEndpointBindingInput,
  ): EndpointBinding {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO endpoint_bindings (
          action, host, method, url_template, required_headers_json,
          body_template_json, response_path_hints_json, sample_status,
          verified_at, notes, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(action) DO UPDATE SET
          host = excluded.host,
          method = excluded.method,
          url_template = excluded.url_template,
          required_headers_json = excluded.required_headers_json,
          body_template_json = excluded.body_template_json,
          response_path_hints_json = excluded.response_path_hints_json,
          sample_status = excluded.sample_status,
          verified_at = excluded.verified_at,
          notes = excluded.notes,
          updated_at = excluded.updated_at`,
      )
      .run(
        action,
        input.host,
        input.method,
        input.urlTemplate,
        JSON.stringify(input.requiredHeaders),
        input.bodyTemplate ? JSON.stringify(input.bodyTemplate) : null,
        JSON.stringify(input.responsePathHints),
        input.sampleStatus,
        input.verifiedAt,
        input.notes,
        now,
      );

    const saved = this.getByAction(action);
    if (!saved) {
      throw new Error(`Failed to reload endpoint binding ${action}`);
    }
    return saved;
  }

  delete(action: EndpointAction): boolean {
    const result = this.db
      .prepare(`DELETE FROM endpoint_bindings WHERE action = ?`)
      .run(action);
    return Number(result.changes) > 0;
  }

  private mapRow(row: EndpointBindingRow): EndpointBinding {
    return {
      action: row.action,
      host: row.host,
      method: row.method,
      urlTemplate: row.url_template,
      requiredHeaders: JSON.parse(row.required_headers_json) as string[],
      bodyTemplate: row.body_template_json
        ? (JSON.parse(row.body_template_json) as Record<string, unknown>)
        : null,
      responsePathHints: JSON.parse(row.response_path_hints_json) as Record<
        string,
        string
      >,
      sampleStatus: row.sample_status,
      verifiedAt: row.verified_at,
      notes: row.notes,
      updatedAt: row.updated_at,
    };
  }
}
