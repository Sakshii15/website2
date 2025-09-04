exports.up = function(knex) {
  return knex.schema.createTable('vehicles', function(table) {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('transport_provider_id').notNullable().references('id').inTable('transport_providers').onDelete('CASCADE');
    table.string('vehicle_number', 50).notNullable().unique();
    table.string('vehicle_type', 100).notNullable();
    table.string('vehicle_category', 100).notNullable();
    table.string('brand', 100);
    table.string('model', 100);
    table.integer('year').unsigned();
    table.string('color', 50);
    table.integer('seating_capacity').unsigned().notNullable();
    table.integer('luggage_capacity').unsigned();
    table.string('fuel_type', 50);
    table.string('transmission', 50);
    table.string('ac_type', 50);
    table.boolean('is_ac').defaultTo(true);
    table.boolean('is_wheelchair_accessible').defaultTo(false);
    table.jsonb('amenities').defaultTo('[]');
    table.jsonb('features').defaultTo('[]');
    table.jsonb('images').defaultTo('[]');
    table.string('insurance_number', 100);
    table.date('insurance_expiry');
    table.string('permit_number', 100);
    table.date('permit_expiry');
    table.string('fitness_certificate', 100);
    table.date('fitness_expiry');
    table.string('puc_certificate', 100);
    table.date('puc_expiry');
    table.decimal('base_price_per_km', 8, 2).notNullable();
    table.decimal('current_price_per_km', 8, 2).notNullable();
    table.string('currency', 3).defaultTo('INR');
    table.jsonb('pricing_rules').defaultTo('{}');
    table.jsonb('additional_charges').defaultTo('{}');
    table.enum('status', ['available', 'booked', 'maintenance', 'out_of_service']).notNullable().defaultTo('available');
    table.boolean('is_active').notNullable().defaultTo(true);
    table.boolean('is_verified').defaultTo(false);
    table.jsonb('current_location').defaultTo('{}');
    table.decimal('current_latitude', 10, 8);
    table.decimal('current_longitude', 11, 8);
    table.timestamp('last_location_update');
    table.jsonb('maintenance_schedule').defaultTo('{}');
    table.timestamp('last_maintenance');
    table.timestamp('next_maintenance');
    table.jsonb('driver_assignment').defaultTo('{}');
    table.jsonb('metadata').defaultTo('{}');
    table.timestamps(true, true);
    
    // Indexes
    table.index(['transport_provider_id', 'vehicle_type']);
    table.index(['transport_provider_id', 'status']);
    table.index(['vehicle_number', 'status']);
    table.index(['status', 'is_active']);
    table.index(['current_latitude', 'current_longitude']);
    table.index(['last_location_update']);
    table.index(['created_at']);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('vehicles');
};
