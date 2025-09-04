exports.up = function(knex) {
  return knex.schema.createTable('food_vendors', function(table) {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.string('vendor_name', 255).notNullable();
    table.string('trade_name', 255);
    table.string('license_number', 100).unique();
    table.string('fssai_number', 100).unique();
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
    table.jsonb('cuisine_types').defaultTo('[]');
    table.jsonb('meal_types').defaultTo('[]');
    table.jsonb('dietary_options').defaultTo('[]');
    table.jsonb('special_requirements').defaultTo('[]');
    table.integer('daily_capacity').unsigned().defaultTo(0);
    table.integer('current_capacity').unsigned().defaultTo(0);
    table.jsonb('kitchen_facilities').defaultTo('[]');
    table.jsonb('hygiene_certificates').defaultTo('[]');
    table.jsonb('quality_standards').defaultTo('[]');
    table.jsonb('pricing_structure').defaultTo('{}');
    table.jsonb('commission_structure').defaultTo('{}');
    table.decimal('commission_rate', 5, 2).defaultTo(0);
    table.jsonb('payment_terms').defaultTo('{}');
    table.jsonb('sla_requirements').defaultTo('{}');
    table.boolean('real_time_inventory_enabled').defaultTo(true);
    table.boolean('auto_assignment_enabled').defaultTo(false);
    table.boolean('qr_redemption_enabled').defaultTo(true);
    table.jsonb('delivery_options').defaultTo('[]');
    table.jsonb('packaging_info').defaultTo('{}');
    table.jsonb('allergen_info').defaultTo('[]');
    table.jsonb('nutritional_info').defaultTo('{}');
    table.jsonb('metadata').defaultTo('{}');
    table.timestamps(true, true);
    
    // Indexes
    table.index(['status', 'city', 'state']);
    table.index(['is_verified', 'status']);
    table.index(['license_number', 'status']);
    table.index(['fssai_number']);
    table.index(['gst_number']);
    table.index(['latitude', 'longitude']);
    table.index(['cuisine_types']);
    table.index(['created_at']);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('food_vendors');
};
