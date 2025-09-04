exports.up = function(knex) {
  return knex.schema.createTable('hotels', function(table) {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.string('name', 255).notNullable();
    table.string('chain_name', 255);
    table.string('brand', 255);
    table.integer('star_rating').unsigned().min(1).max(7);
    table.jsonb('address').notNullable().defaultTo('{}');
    table.string('city', 100).notNullable();
    table.string('state', 100);
    table.string('country', 100).notNullable();
    table.string('postal_code', 20);
    table.decimal('latitude', 10, 8);
    table.decimal('longitude', 11, 8);
    table.string('timezone', 50).defaultTo('UTC');
    table.string('contact_email', 255);
    table.string('contact_phone', 20);
    table.string('website', 500);
    table.jsonb('amenities').defaultTo('[]');
    table.jsonb('facilities').defaultTo('[]');
    table.enum('status', ['active', 'inactive', 'maintenance', 'closed']).notNullable().defaultTo('active');
    table.boolean('is_verified').defaultTo(false);
    table.boolean('is_preferred_partner').defaultTo(false);
    table.jsonb('operating_hours').defaultTo('{}');
    table.jsonb('check_in_policy').defaultTo('{}');
    table.jsonb('check_out_policy').defaultTo('{}');
    table.jsonb('cancellation_policy').defaultTo('{}');
    table.jsonb('pet_policy').defaultTo('{}');
    table.jsonb('accessibility_features').defaultTo('[]');
    table.jsonb('parking_info').defaultTo('{}');
    table.jsonb('transportation_info').defaultTo('{}');
    table.jsonb('payment_methods').defaultTo('[]');
    table.jsonb('tax_info').defaultTo('{}');
    table.jsonb('commission_structure').defaultTo('{}');
    table.decimal('commission_rate', 5, 2).defaultTo(0);
    table.jsonb('sla_requirements').defaultTo('{}');
    table.boolean('auto_confirmation_enabled').defaultTo(false);
    table.boolean('real_time_inventory_enabled').defaultTo(true);
    table.boolean('qr_checkin_enabled').defaultTo(true);
    table.jsonb('metadata').defaultTo('{}');
    table.timestamps(true, true);
    
    // Indexes
    table.index(['status', 'city', 'country']);
    table.index(['star_rating', 'status']);
    table.index(['latitude', 'longitude']);
    table.index(['is_verified', 'status']);
    table.index(['created_at']);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('hotels');
};
