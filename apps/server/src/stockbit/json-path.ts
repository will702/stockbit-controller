export function getByPath(obj: unknown, dotPath: string | undefined): unknown {
  if (!dotPath || obj === null || obj === undefined) return undefined;
  const parts = dotPath.split('.').filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(part);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) {
        return undefined;
      }
      cur = cur[idx];
    } else if (typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

export function renderBodyTemplate(
  template: unknown,
  vars: Record<string, string | number>,
): unknown {
  if (template === null || template === undefined) return template;

  if (typeof template === 'string') {
    const exactMatch = /^\{([a-zA-Z0-9_]+)\}$/.exec(template.trim());
    if (exactMatch && exactMatch[1]) {
      const key = exactMatch[1];
      if (vars[key] !== undefined) {
        return vars[key];
      }
    }
    return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (full, key: string) => {
      return vars[key] !== undefined ? String(vars[key]) : full;
    });
  }

  if (Array.isArray(template)) {
    return template.map((item) => renderBodyTemplate(item, vars));
  }

  if (typeof template === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(template as Record<string, unknown>)) {
      out[k] = renderBodyTemplate(v, vars);
    }
    return out;
  }

  return template;
}

export function resolveBoundUrl(
  host: string,
  urlTemplate: string,
  vars: Record<string, string | number> = {},
): string {
  const cleanHost = host.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (cleanHost !== 'stockbit.com' && !cleanHost.endsWith('.stockbit.com')) {
    throw new Error(`Invalid Stockbit host: ${cleanHost}`);
  }

  let resolvedPath = urlTemplate.trim();
  if (/^https?:\/\//i.test(resolvedPath)) {
    const u = new URL(resolvedPath);
    resolvedPath = `${u.pathname}${u.search}`;
  }
  if (!resolvedPath.startsWith('/')) {
    resolvedPath = `/${resolvedPath}`;
  }

  resolvedPath = resolvedPath.replace(/\{([a-zA-Z0-9_]+)\}/g, (full, key: string) => {
    const val = vars[key];
    return val !== undefined ? encodeURIComponent(String(val)) : full;
  });

  return `https://${cleanHost}${resolvedPath}`;
}
