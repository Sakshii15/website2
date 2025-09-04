exports.up = function(knex) {
  return knex.schema.createTable('bookings', function(table) {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('airline_id').notNullable().references('id').inTable('airlines').onDelete('CASCADE');
    table.uuid('passenger_id').notNullable().references('id').inTable('passengers').onDelete('CASCADE');
    table.string('booking_reference', 50).unique().notNullable().index();
    table.string('pnr', 20).notNullable().index();
    table.string('flight_number', 20);
    table.string('origin_airport', 10);
    table.string('destination_airport', 10);
    table.timestamp('flight_departure_time');
    table.timestamp('flight_arrival_time');
    table.timestamp('disruption_time');
    table.enum('disruption_type', ['delay', 'cancellation', 'diversion', 'technical', 'weather', 'other']).notNullable();
    table.text('disruption_reason');
    table.enum('status', ['pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'failed']).notNullable().defaultTo('pending');
    table.enum('priority', ['low', 'normal', 'high', 'urgent', 'vip']).notNullable().defaultTo('normal');
    table.jsonb('services_requested').notNullable().defaultTo('{}');
    table.jsonb('services_confirmed').defaultTo('{}');
    table.jsonb('services_completed').defaultTo('{}');
    table.decimal('total_cost', 10, 2).defaultTo(0);
    table.string('currency', 3).defaultTo('INR');
    table.jsonb('cost_breakdown').defaultTo('{}');
    table.jsonb('gst_details').defaultTo('{}');
    table.jsonb('payment_info').defaultTo('{}');
    table.enum('payment_status', ['pending', 'partial', 'completed', 'failed', 'refunded']).defaultTo('pending');
    table.timestamp('booking_confirmation_time');
    table.timestamp('service_start_time');
    table.timestamp('service_end_time');
    table.jsonb('special_requirements').defaultTo('[]');
    table.jsonb('notes').defaultTo('{}');
    table.jsonb('metadata').defaultTo('{}');
    table.timestamps(true, true);
    
    // Indexes
    table.index(['airline_id', 'status']);
    table.index(['passenger_id', 'status']);
    table.index(['booking_reference', 'status']);
    table.index(['pnr', 'status']);
    table.index(['flight_number', 'disruption_time']);
    table.index(['status', 'priority']);
    table.index(['disruption_time', 'status']);
    table.index(['created_at']);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('bookings');
};
