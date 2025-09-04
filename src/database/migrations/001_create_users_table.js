exports.up = function(knex) {
  return knex.schema.createTable('users', function(table) {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.string('email', 255).notNullable().unique().index();
    table.string('password_hash', 255).notNullable();
    table.string('first_name', 100).notNullable();
    table.string('last_name', 100).notNullable();
    table.string('phone', 20);
    table.enum('role', ['admin', 'airline_staff', 'hotel_staff', 'transport_staff', 'food_vendor', 'passenger']).notNullable().defaultTo('passenger');
    table.boolean('is_active').notNullable().defaultTo(true);
    table.boolean('is_blocked').notNullable().defaultTo(false);
    table.boolean('email_verified').notNullable().defaultTo(false);
    table.boolean('phone_verified').notNullable().defaultTo(false);
    table.string('profile_picture', 500);
    table.jsonb('preferences').defaultTo('{}');
    table.string('timezone', 50).defaultTo('UTC');
    table.string('language', 10).defaultTo('en');
    table.timestamp('last_login_at');
    table.timestamp('password_changed_at').defaultTo(knex.fn.now());
    table.string('password_reset_token', 255);
    table.timestamp('password_reset_expires_at');
    table.string('email_verification_token', 255);
    table.timestamp('email_verification_expires_at');
    table.string('refresh_token', 500);
    table.timestamp('refresh_token_expires_at');
    table.jsonb('metadata').defaultTo('{}');
    table.timestamps(true, true);
    
    // Indexes
    table.index(['role', 'is_active']);
    table.index(['email_verified', 'is_active']);
    table.index(['created_at']);
    table.index(['last_login_at']);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('users');
};
