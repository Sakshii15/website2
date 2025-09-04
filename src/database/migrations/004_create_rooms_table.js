exports.up = function(knex) {
  return knex.schema.createTable('rooms', function(table) {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('hotel_id').notNullable().references('id').inTable('hotels').onDelete('CASCADE');
    table.string('room_number', 50);
    table.string('room_type', 100).notNullable();
    table.string('room_category', 100).notNullable();
    table.text('description');
    table.integer('floor').unsigned();
    table.integer('max_occupancy').unsigned().notNullable().defaultTo(2);
    table.integer('bed_count').unsigned().defaultTo(1);
    table.string('bed_type', 100).defaultTo('double');
    table.decimal('room_size_sqm', 8, 2);
    table.jsonb('amenities').defaultTo('[]');
    table.jsonb('features').defaultTo('[]');
    table.jsonb('images').defaultTo('[]');
    table.decimal('base_price', 10, 2).notNullable();
    table.decimal('current_price', 10, 2).notNullable();
    table.string('currency', 3).defaultTo('INR');
    table.jsonb('pricing_rules').defaultTo('{}');
    table.jsonb('seasonal_pricing').defaultTo('{}');
    table.jsonb('discounts').defaultTo('{}');
    table.integer('total_rooms').unsigned().notNullable().defaultTo(1);
    table.integer('available_rooms').unsigned().notNullable().defaultTo(1);
    table.integer('booked_rooms').unsigned().notNullable().defaultTo(0);
    table.integer('maintenance_rooms').unsigned().notNullable().defaultTo(0);
    table.enum('status', ['available', 'booked', 'maintenance', 'out_of_service']).notNullable().defaultTo('available');
    table.boolean('is_active').notNullable().defaultTo(true);
    table.boolean('is_smoking_allowed').defaultTo(false);
    table.boolean('is_pet_friendly').defaultTo(false);
    table.boolean('is_wheelchair_accessible').defaultTo(false);
    table.jsonb('housekeeping_schedule').defaultTo('{}');
    table.jsonb('maintenance_schedule').defaultTo('{}');
    table.jsonb('metadata').defaultTo('{}');
    table.timestamps(true, true);
    
    // Indexes
    table.index(['hotel_id', 'room_type']);
    table.index(['hotel_id', 'status']);
    table.index(['hotel_id', 'room_category']);
    table.index(['status', 'available_rooms']);
    table.index(['base_price', 'status']);
    table.index(['created_at']);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('rooms');
};
