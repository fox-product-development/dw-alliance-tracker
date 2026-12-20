require("dotenv").config({ path: ".env.local" });

const { Client } = require("pg");

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  try {
    // Drop and re-add in one statement, so the rule is never absent.
    await client.query(
      `ALTER TABLE events
         DROP CONSTRAINT events_event_type_check,
         ADD CONSTRAINT events_event_type_check CHECK (event_type IN
           ('vs','poll','frankie','zombies','contribution','war',
            'black_gold','kill_event','car_cp'))`,
    );

    const result = await client.query(
      `SELECT pg_get_constraintdef(oid) AS definition
       FROM pg_constraint
       WHERE conrelid = 'events'::regclass
         AND conname = 'events_event_type_check'`,
    );

    console.log("events_event_type_check now:");
    console.log(result.rows[0].definition);
  } catch (err) {
    console.error("Failed:", err.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main();
