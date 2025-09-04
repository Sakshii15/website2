exports.up = function(knex) {
  return knex.schema.createTable('passengers', function(table) {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.string('pnr', 20).unique().index();
    table.string('booking_reference', 50).unique().index();
    table.string('first_name', 100).notNullable();
    table.string('last_name', 100).notNullable();
    table.string('email', 255);
    table.string('phone', 20);
    table.date('date_of_birth');
    table.enum('gender', ['male', 'female', 'other', 'prefer_not_to_say']);
    table.string('nationality', 100);
    table.string('passport_number', 100);
    table.date('passport_expiry');
    table.string('national_id', 100);
    table.jsonb('address').defaultTo('{}');
    table.string('city', 100);
    table.string('state', 100);
    table.string('country', 100);
    table.string('postal_code', 20);
    table.jsonb('emergency_contact').defaultTo('{}');
    table.jsonb('special_requirements').defaultTo('[]');
    table.jsonb('dietary_restrictions').defaultTo('[]');
    table.jsonb('medical_conditions').defaultTo('[]');
    table.jsonb('accessibility_needs').defaultTo('[]');
    table.jsonb('preferences').defaultTo('{}');
    table.string('frequent_flyer_number', 100);
    table.string('loyalty_program', 100);
    table.enum('status', ['active', 'inactive', 'blocked']).notNullable().defaultTo('active');
    table.boolean('is_verified').defaultTo(false);
    table.boolean('is_vip').defaultTo(false);
    table.jsonb('metadata').defaultTo('{}');
    table.timestamps(true, true);
    
    // Indexes
    table.index(['first_name', 'last_name']);
    table.index(['email', 'status']);
    table.index(['phone', 'status']);
    table.index(['status', 'is_verified']);
    table.index(['created_at']);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('passengers');
};
