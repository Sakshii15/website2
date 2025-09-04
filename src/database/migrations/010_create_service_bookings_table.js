exports.up = function(knex) {
  return knex.schema.createTable('service_bookings', function(table) {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('booking_id').notNullable().references('id').inTable('bookings').onDelete('CASCADE');
    table.uuid('passenger_id').notNullable().references('id').inTable('passengers').onDelete('CASCADE');
    table.enum('service_type', ['hotel', 'transport', 'food']).notNullable();
    table.uuid('service_provider_id').notNullable(); // References hotels, transport_providers, or food_vendors
    table.string('service_provider_type', 50).notNullable(); // 'hotel', 'transport_provider', 'food_vendor'
    table.string('service_reference', 50).unique().index();
    table.enum('status', ['pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'failed']).notNullable().defaultTo('pending');
    table.enum('priority', ['low', 'normal', 'high', 'urgent', 'vip']).notNullable().defaultTo('normal');
    
    // Service-specific details (stored as JSON for flexibility)
    table.jsonb('service_details').notNullable().defaultTo('{}');
    table.jsonb('requirements').defaultTo('{}');
    table.jsonb('special_requests').defaultTo('[]');
    
    // Timing
    table.timestamp('requested_start_time').notNullable();
    table.timestamp('requested_end_time').notNullable();
    table.timestamp('confirmed_start_time');
    table.timestamp('confirmed_end_time');
    table.timestamp('actual_start_time');
    table.timestamp('actual_end_time');
    
    // Location
    table.jsonb('pickup_location').defaultTo('{}');
    table.jsonb('dropoff_location').defaultTo('{}');
    table.decimal('pickup_latitude', 10, 8);
    table.decimal('pickup_longitude', 11, 8);
    table.decimal('dropoff_latitude', 10, 8);
    table.decimal('dropoff_longitude', 11, 8);
    
    // Pricing
    table.decimal('quoted_price', 10, 2).notNullable();
    table.decimal('final_price', 10, 2);
    table.string('currency', 3).defaultTo('INR');
    table.jsonb('price_breakdown').defaultTo('{}');
    table.jsonb('additional_charges').defaultTo('{}');
    table.jsonb('discounts').defaultTo('{}');
    table.jsonb('gst_details').defaultTo('{}');
    
    // Assignment
    table.uuid('assigned_resource_id'); // room_id, vehicle_id, or meal_id
    table.string('assigned_resource_type', 50);
    table.jsonb('assignment_details').defaultTo('{}');
    
    // QR Code
    table.string('qr_code', 500).unique().index();
    table.timestamp('qr_code_expiry');
    table.boolean('qr_code_used').defaultTo(false);
    table.timestamp('qr_code_used_at');
    
    // Tracking
    table.jsonb('tracking_info').defaultTo('{}');
    table.jsonb('status_updates').defaultTo('[]');
    table.jsonb('notes').defaultTo('{}');
    
    // SLA and compliance
    table.jsonb('sla_requirements').defaultTo('{}');
    table.timestamp('sla_deadline');
    table.boolean('sla_met').defaultTo(true);
    table.jsonb('sla_violations').defaultTo('[]');
    
    // Cancellation
    table.boolean('is_cancellable').defaultTo(true);
    table.timestamp('cancellation_deadline');
    table.jsonb('cancellation_policy').defaultTo('{}');
    table.decimal('cancellation_charges', 10, 2).defaultTo(0);
    
    // Audit
    table.jsonb('audit_trail').defaultTo('[]');
    table.jsonb('metadata').defaultTo('{}');
    table.timestamps(true, true);
    
    // Indexes
    table.index(['booking_id', 'service_type']);
    table.index(['passenger_id', 'service_type']);
    table.index(['service_provider_id', 'service_provider_type']);
    table.index(['status', 'priority']);
    table.index(['service_type', 'status']);
    table.index(['requested_start_time', 'status']);
    table.index(['qr_code', 'status']);
    table.index(['created_at']);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('service_bookings');
};
