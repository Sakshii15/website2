exports.up = function(knex) {
  return knex.schema.createTable('airlines', function(table) {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.string('name', 255).notNullable();
    table.string('iata_code', 3).unique().index();
    table.string('icao_code', 4).unique().index();
    table.string('logo', 500);
    table.string('website', 500);
    table.string('contact_email', 255);
    table.string('contact_phone', 20);
    table.string('emergency_contact', 20);
    table.jsonb('address').notNullable().defaultTo('{}');
    table.string('country', 100).notNullable();
    table.string('timezone', 50).defaultTo('UTC');
    table.enum('status', ['active', 'inactive', 'suspended']).notNullable().defaultTo('active');
    table.jsonb('preferences').defaultTo('{}');
    table.jsonb('service_areas').defaultTo('[]');
    table.decimal('credit_limit', 15, 2).defaultTo(0);
    table.decimal('current_balance', 15, 2).defaultTo(0);
    table.jsonb('payment_terms').defaultTo('{}');
    table.jsonb('sla_requirements').defaultTo('{}');
    table.boolean('auto_booking_enabled').defaultTo(false);
    table.boolean('real_time_tracking_enabled').defaultTo(true);
    table.boolean('notification_enabled').defaultTo(true);
    table.jsonb('notification_preferences').defaultTo('{}');
    table.jsonb('metadata').defaultTo('{}');
    table.timestamps(true, true);
    
    // Indexes
    table.index(['status', 'country']);
    table.index(['iata_code', 'status']);
    table.index(['created_at']);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('airlines');
};
