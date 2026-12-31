// Reads the database STRUCTURE from PostgreSQL's system catalogs.
// It never reads application rows.

async function readSchema(client, ignoredTables = []) {
    const columns = await client.query(
        `SELECT
            c.relname AS table_name,
            a.attname AS column_name,
            format_type(a.atttypid, a.atttypmod) AS type,
            a.attnotnull AS not_null,
            pg_get_expr(d.adbin, d.adrelid) AS default_value
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_attribute a
             ON a.attrelid = c.oid
            AND a.attnum > 0
            AND NOT a.attisdropped
         LEFT JOIN pg_attrdef d
             ON d.adrelid = c.oid
            AND d.adnum = a.attnum
         WHERE n.nspname = current_schema()
           AND c.relkind IN ('r', 'p')
           AND NOT (c.relname = ANY($1::text[]))
         ORDER BY c.relname, a.attname`,
        [ignoredTables]
    );

    // PostgreSQL 18 also lists NOT NULL as constraints (type "n"). Older
    // versions do not, and the columns query already covers NOT NULL.
    const constraints = await client.query(
        `SELECT
            c.relname AS table_name,
            pg_get_constraintdef(con.oid) AS definition
         FROM pg_constraint con
         JOIN pg_class c ON c.oid = con.conrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = current_schema()
           AND con.contype IN ('p', 'u', 'f', 'c')
           AND NOT (c.relname = ANY($1::text[]))
         ORDER BY c.relname, definition`,
        [ignoredTables]
    );

    // Indexes that back a constraint are already covered above.
    const indexes = await client.query(
        `SELECT
            t.relname AS table_name,
            replace(
                pg_get_indexdef(i.indexrelid),
                ' ON ' || quote_ident(n.nspname) || '.',
                ' ON '
            ) AS definition
         FROM pg_index i
         JOIN pg_class t ON t.oid = i.indrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
         WHERE n.nspname = current_schema()
           AND NOT EXISTS (
               SELECT 1 FROM pg_constraint con WHERE con.conindid = i.indexrelid
                 AND con.contype IN ('p', 'u')
           )
           AND NOT (t.relname = ANY($1::text[]))
         ORDER BY t.relname, definition`,
        [ignoredTables]
    );

    const schema = {};

    for (const row of columns.rows) {
        schema[row.table_name] ??= { columns: {}, constraints: [], indexes: [] };
        schema[row.table_name].columns[row.column_name] = {
            type: row.type,
            notNull: row.not_null,
            default: row.default_value
        };
    }

    for (const row of constraints.rows) {
        schema[row.table_name].constraints.push(row.definition);
    }

    for (const row of indexes.rows) {
        schema[row.table_name].indexes.push(row.definition);
    }

    return schema;
}

// Anything missing or different is an error. Extra objects are only warnings:
// they do not mean that a migration was skipped.
function compareSchemas(expected, actual) {
    const errors = [];
    const warnings = [];

    for (const [tableName, table] of Object.entries(expected)) {
        const actualTable = actual[tableName];

        if (!actualTable) {
            errors.push(`Missing table: ${tableName}`);
            continue;
        }

        for (const [columnName, column] of Object.entries(table.columns)) {
            const actualColumn = actualTable.columns[columnName];
            const label = `${tableName}.${columnName}`;

            if (!actualColumn) {
                errors.push(`Missing column: ${label}`);
                continue;
            }

            for (const property of ["type", "notNull", "default"]) {
                if (actualColumn[property] !== column[property]) {
                    errors.push(
                        `Different ${property} for ${label}: expected ${column[property]}, found ${actualColumn[property]}`
                    );
                }
            }
        }

        for (const columnName of Object.keys(actualTable.columns)) {
            if (!table.columns[columnName]) {
                warnings.push(`Extra column: ${tableName}.${columnName}`);
            }
        }

        for (const kind of ["constraints", "indexes"]) {
            for (const definition of table[kind]) {
                if (!actualTable[kind].includes(definition)) {
                    errors.push(
                        `Missing from ${tableName} ${kind}: ${definition}`
                    );
                }
            }

            for (const definition of actualTable[kind]) {
                if (!table[kind].includes(definition)) {
                    warnings.push(
                        `Extra in ${tableName} ${kind}: ${definition}`
                    );
                }
            }
        }
    }

    for (const tableName of Object.keys(actual)) {
        if (!expected[tableName]) warnings.push(`Extra table: ${tableName}`);
    }

    return { errors, warnings };
}

module.exports = { readSchema, compareSchemas };
