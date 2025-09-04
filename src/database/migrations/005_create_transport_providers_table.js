exports.up = function(knex) {
  return knex.schema.createTable('transport_providers', function(table) {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.string('company_name', 255).notNullable();
    table.string('trade_name', 255);
    table.string('license_number', 100).unique();
    table.string('gst_number', 20).unique();
    table.string('pan_number', 20).unique();
    table.jsonb('address').notNullable().defaultTo('{}');
    table.string('city', 100).notNullable();
    table.string('state', 100).notNullable();
    table.string('country', 100).notNullable().defaultTo('India');
    table.string('postal_code', 20);
    table.decimal('latitude', 10, 8);
    table.decimal('longitude', 11, 8);
    table.string('contact_person', 255);
    table.string('contact_email', 255);
    table.string('contact_phone', 20);
    table.string('emergency_contact', 20);
    table.string('website', 500);
    table.enum('status', ['active', 'inactive', 'suspended', 'pending_verification']).notNullable().defaultTo('pending_verification');
    table.boolean('is_verified').defaultTo(false);
    table.boolean('is_preferred_partner').defaultTo(false);
    table.jsonb('service_areas').defaultTo('[]');
    table.jsonb('operating_hours').defaultTo('{}');
    table.jsonb('fleet_capacity').defaultTo('{}');
    table.integer('total_vehicles').unsigned().defaultTo(0);
    table.integer('available_vehicles').unsigned().defaultTo(0);
    table.jsonb('vehicle_types').defaultTo('[]');
    table.jsonb('amenities').defaultTo('[]');
    table.jsonb('safety_features').defaultTo('[]');
    table.jsonb('insurance_info').defaultTo('{}');
    table.jsonb('permit_info').defaultTo('{}');
    table.jsonb('driver_requirements').defaultTo('{}');
    table.jsonb('pricing_structure').defaultTo('{}');
    table.jsonb('commission_structure').defaultTo('{}');
    table.decimal('commission_rate', 5, 2).defaultTo(0);
    table.jsonb('payment_terms').defaultTo('{}');
    table.jsonb('sla_requirements').defaultTo('{}');
    table.boolean('real_time_tracking_enabled').defaultTo(true);
    table.boolean('auto_assignment_enabled').defaultTo(false);
    table.boolean('qr_validation_enabled').defaultTo(true);
    table.jsonb('metadata').defaultTo('{}');
    table.timestamps(true, true);
    
    // Indexes
    table.index(['status', 'city', 'state']);
    table.index(['is_verified', 'status']);
    table.index(['license_number', 'status']);
    table.index(['gst_number']);
    table.index(['latitude', 'longitude']);
    table.index(['created_at']);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('transport_providers');
};
