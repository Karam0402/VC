BEGIN TRY

BEGIN TRAN;

-- CreateSchema
IF NOT EXISTS (SELECT * FROM sys.schemas WHERE name = N'dbo') EXEC sp_executesql N'CREATE SCHEMA [dbo];';

-- CreateTable
CREATE TABLE [dbo].[business_settings] (
    [id] NVARCHAR(36) NOT NULL,
    [business_name] NVARCHAR(max) NOT NULL,
    [legal_name] NVARCHAR(max),
    [logo_url] NVARCHAR(max),
    [gstin] NVARCHAR(15),
    [pan] NVARCHAR(10),
    [fssai_license_no] NVARCHAR(max),
    [contact_phone] NVARCHAR(max),
    [contact_email] NVARCHAR(max),
    [whatsapp_number] NVARCHAR(max),
    [currency] NCHAR(3) NOT NULL CONSTRAINT [business_settings_currency_df] DEFAULT 'INR',
    [timezone] NVARCHAR(max) NOT NULL CONSTRAINT [business_settings_timezone_df] DEFAULT 'Asia/Kolkata',
    [prices_include_tax] BIT NOT NULL CONSTRAINT [business_settings_prices_include_tax_df] DEFAULT 1,
    [invoice_config] NVARCHAR(max) NOT NULL CONSTRAINT [business_settings_invoice_config_df] DEFAULT '{}',
    [notification_config] NVARCHAR(max) NOT NULL CONSTRAINT [business_settings_notification_config_df] DEFAULT '{}',
    [payment_config] NVARCHAR(max) NOT NULL CONSTRAINT [business_settings_payment_config_df] DEFAULT '{}',
    [loyalty_points_per_rupee] DECIMAL(8,4) NOT NULL CONSTRAINT [business_settings_loyalty_points_per_rupee_df] DEFAULT 0,
    [loyalty_point_value] DECIMAL(8,4) NOT NULL CONSTRAINT [business_settings_loyalty_point_value_df] DEFAULT 0,
    [referral_bonus_points] INT NOT NULL CONSTRAINT [business_settings_referral_bonus_points_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [business_settings_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [business_settings_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[branches] (
    [id] NVARCHAR(36) NOT NULL,
    [code] NVARCHAR(16) NOT NULL,
    [name] NVARCHAR(max) NOT NULL,
    [address_line1] NVARCHAR(max) NOT NULL,
    [address_line2] NVARCHAR(max),
    [city] NVARCHAR(max) NOT NULL,
    [state] NVARCHAR(max) NOT NULL,
    [state_code] NVARCHAR(2) NOT NULL,
    [pincode] NVARCHAR(6) NOT NULL,
    [latitude] DECIMAL(9,6),
    [longitude] DECIMAL(9,6),
    [phone] NVARCHAR(max),
    [gstin] NVARCHAR(15),
    [is_active] BIT NOT NULL CONSTRAINT [branches_is_active_df] DEFAULT 1,
    [accepts_online_orders] BIT NOT NULL CONSTRAINT [branches_accepts_online_orders_df] DEFAULT 1,
    [delivery_enabled] BIT NOT NULL CONSTRAINT [branches_delivery_enabled_df] DEFAULT 1,
    [pickup_enabled] BIT NOT NULL CONSTRAINT [branches_pickup_enabled_df] DEFAULT 1,
    [delivery_radius_km] DECIMAL(6,2) NOT NULL CONSTRAINT [branches_delivery_radius_km_df] DEFAULT 5,
    [min_order_value] DECIMAL(12,2) NOT NULL CONSTRAINT [branches_min_order_value_df] DEFAULT 0,
    [free_delivery_above] DECIMAL(12,2),
    [pickup_lead_minutes] INT NOT NULL CONSTRAINT [branches_pickup_lead_minutes_df] DEFAULT 20,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [branches_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [deleted_at] DATETIME2,
    CONSTRAINT [branches_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [branches_code_key] UNIQUE NONCLUSTERED ([code])
);

-- CreateTable
CREATE TABLE [dbo].[business_hours] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [day_of_week] INT NOT NULL,
    [opens_at] NVARCHAR(5) NOT NULL,
    [closes_at] NVARCHAR(5) NOT NULL,
    [is_closed] BIT NOT NULL CONSTRAINT [business_hours_is_closed_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [business_hours_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [business_hours_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [business_hours_branch_id_day_of_week_opens_at_key] UNIQUE NONCLUSTERED ([branch_id],[day_of_week],[opens_at])
);

-- CreateTable
CREATE TABLE [dbo].[branch_holidays] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [date] DATE NOT NULL,
    [reason] NVARCHAR(max),
    [accept_preorders] BIT NOT NULL CONSTRAINT [branch_holidays_accept_preorders_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [branch_holidays_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [branch_holidays_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [branch_holidays_branch_id_date_key] UNIQUE NONCLUSTERED ([branch_id],[date])
);

-- CreateTable
CREATE TABLE [dbo].[delivery_charge_rules] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [max_distance_km] DECIMAL(6,2) NOT NULL,
    [charge] DECIMAL(12,2) NOT NULL,
    [min_order_value] DECIMAL(12,2) NOT NULL CONSTRAINT [delivery_charge_rules_min_order_value_df] DEFAULT 0,
    [is_active] BIT NOT NULL CONSTRAINT [delivery_charge_rules_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [delivery_charge_rules_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [delivery_charge_rules_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[delivery_time_slots] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [label] NVARCHAR(max) NOT NULL,
    [starts_at] NVARCHAR(5) NOT NULL,
    [ends_at] NVARCHAR(5) NOT NULL,
    [max_orders] INT,
    [extra_charge] DECIMAL(12,2) NOT NULL CONSTRAINT [delivery_time_slots_extra_charge_df] DEFAULT 0,
    [is_active] BIT NOT NULL CONSTRAINT [delivery_time_slots_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [delivery_time_slots_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [delivery_time_slots_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [delivery_time_slots_branch_id_starts_at_ends_at_key] UNIQUE NONCLUSTERED ([branch_id],[starts_at],[ends_at])
);

-- CreateTable
CREATE TABLE [dbo].[document_sequences] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [document_type] NVARCHAR(24) NOT NULL,
    [financial_year] NVARCHAR(7) NOT NULL,
    [prefix] NVARCHAR(16) NOT NULL,
    [next_value] INT NOT NULL CONSTRAINT [document_sequences_next_value_df] DEFAULT 1,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [document_sequences_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [document_sequences_branch_id_document_type_financial_year_key] UNIQUE NONCLUSTERED ([branch_id],[document_type],[financial_year])
);

-- CreateTable
CREATE TABLE [dbo].[tax_rates] (
    [id] NVARCHAR(36) NOT NULL,
    [name] NVARCHAR(450) NOT NULL,
    [rate] DECIMAL(5,2) NOT NULL,
    [cess_rate] DECIMAL(5,2) NOT NULL CONSTRAINT [tax_rates_cess_rate_df] DEFAULT 0,
    [is_active] BIT NOT NULL CONSTRAINT [tax_rates_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [tax_rates_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [tax_rates_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [tax_rates_name_key] UNIQUE NONCLUSTERED ([name])
);

-- CreateTable
CREATE TABLE [dbo].[users] (
    [id] NVARCHAR(36) NOT NULL,
    [type] NVARCHAR(24) NOT NULL CONSTRAINT [users_type_df] DEFAULT 'CUSTOMER',
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [users_status_df] DEFAULT 'ACTIVE',
    [full_name] NVARCHAR(450),
    [email] NVARCHAR(320),
    [email_verified_at] DATETIME2,
    [phone] NVARCHAR(15),
    [phone_verified_at] DATETIME2,
    [password_hash] NVARCHAR(max),
    [avatar_url] NVARCHAR(max),
    [date_of_birth] DATE,
    [anniversary_date] DATE,
    [referral_code] NVARCHAR(12),
    [referred_by_id] NVARCHAR(36),
    [loyalty_balance] INT NOT NULL CONSTRAINT [users_loyalty_balance_df] DEFAULT 0,
    [admin_notes] NVARCHAR(max),
    [promo_opt_in] BIT NOT NULL CONSTRAINT [users_promo_opt_in_df] DEFAULT 1,
    [last_login_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [users_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [deleted_at] DATETIME2,
    CONSTRAINT [users_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[auth_identities] (
    [id] NVARCHAR(36) NOT NULL,
    [user_id] NVARCHAR(36) NOT NULL,
    [provider] NVARCHAR(24) NOT NULL,
    [provider_user_id] NVARCHAR(450) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [auth_identities_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [auth_identities_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [auth_identities_provider_provider_user_id_key] UNIQUE NONCLUSTERED ([provider],[provider_user_id])
);

-- CreateTable
CREATE TABLE [dbo].[otp_codes] (
    [id] NVARCHAR(36) NOT NULL,
    [target] NVARCHAR(450) NOT NULL,
    [purpose] NVARCHAR(24) NOT NULL,
    [code_hash] NVARCHAR(max) NOT NULL,
    [attempts] INT NOT NULL CONSTRAINT [otp_codes_attempts_df] DEFAULT 0,
    [expires_at] DATETIME2 NOT NULL,
    [consumed_at] DATETIME2,
    [ip_address] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [otp_codes_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [otp_codes_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[auth_sessions] (
    [id] NVARCHAR(36) NOT NULL,
    [user_id] NVARCHAR(36) NOT NULL,
    [refresh_token_hash] NVARCHAR(450) NOT NULL,
    [platform] NVARCHAR(24),
    [user_agent] NVARCHAR(max),
    [ip_address] NVARCHAR(max),
    [expires_at] DATETIME2 NOT NULL,
    [revoked_at] DATETIME2,
    [replaced_by_id] NVARCHAR(36),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [auth_sessions_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [last_used_at] DATETIME2,
    CONSTRAINT [auth_sessions_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [auth_sessions_refresh_token_hash_key] UNIQUE NONCLUSTERED ([refresh_token_hash])
);

-- CreateTable
CREATE TABLE [dbo].[password_reset_tokens] (
    [id] NVARCHAR(36) NOT NULL,
    [user_id] NVARCHAR(36) NOT NULL,
    [token_hash] NVARCHAR(450) NOT NULL,
    [expires_at] DATETIME2 NOT NULL,
    [used_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [password_reset_tokens_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [password_reset_tokens_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [password_reset_tokens_token_hash_key] UNIQUE NONCLUSTERED ([token_hash])
);

-- CreateTable
CREATE TABLE [dbo].[device_tokens] (
    [id] NVARCHAR(36) NOT NULL,
    [user_id] NVARCHAR(36) NOT NULL,
    [token] NVARCHAR(450) NOT NULL,
    [platform] NVARCHAR(24) NOT NULL,
    [last_seen_at] DATETIME2 NOT NULL CONSTRAINT [device_tokens_last_seen_at_df] DEFAULT CURRENT_TIMESTAMP,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [device_tokens_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [device_tokens_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [device_tokens_token_key] UNIQUE NONCLUSTERED ([token])
);

-- CreateTable
CREATE TABLE [dbo].[roles] (
    [id] NVARCHAR(36) NOT NULL,
    [code] NVARCHAR(48) NOT NULL,
    [name] NVARCHAR(max) NOT NULL,
    [description] NVARCHAR(max),
    [is_system] BIT NOT NULL CONSTRAINT [roles_is_system_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [roles_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [roles_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [roles_code_key] UNIQUE NONCLUSTERED ([code])
);

-- CreateTable
CREATE TABLE [dbo].[permissions] (
    [id] NVARCHAR(36) NOT NULL,
    [code] NVARCHAR(64) NOT NULL,
    [module] NVARCHAR(32) NOT NULL,
    [description] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [permissions_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [permissions_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [permissions_code_key] UNIQUE NONCLUSTERED ([code])
);

-- CreateTable
CREATE TABLE [dbo].[user_roles] (
    [id] NVARCHAR(36) NOT NULL,
    [user_id] NVARCHAR(36) NOT NULL,
    [role_id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36),
    [granted_by_id] NVARCHAR(36),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [user_roles_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [user_roles_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[role_permissions] (
    [role_id] NVARCHAR(36) NOT NULL,
    [permission_id] NVARCHAR(36) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [role_permissions_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [role_permissions_pkey] PRIMARY KEY CLUSTERED ([role_id],[permission_id])
);

-- CreateTable
CREATE TABLE [dbo].[customer_addresses] (
    [id] NVARCHAR(36) NOT NULL,
    [user_id] NVARCHAR(36) NOT NULL,
    [label] NVARCHAR(24) NOT NULL CONSTRAINT [customer_addresses_label_df] DEFAULT 'HOME',
    [recipient_name] NVARCHAR(max) NOT NULL,
    [phone] NVARCHAR(15) NOT NULL,
    [address_line1] NVARCHAR(max) NOT NULL,
    [address_line2] NVARCHAR(max),
    [landmark] NVARCHAR(max),
    [city] NVARCHAR(max) NOT NULL,
    [state] NVARCHAR(max) NOT NULL,
    [pincode] NVARCHAR(6) NOT NULL,
    [latitude] DECIMAL(9,6),
    [longitude] DECIMAL(9,6),
    [google_place_id] NVARCHAR(max),
    [is_default] BIT NOT NULL CONSTRAINT [customer_addresses_is_default_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [customer_addresses_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [deleted_at] DATETIME2,
    CONSTRAINT [customer_addresses_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[loyalty_transactions] (
    [id] NVARCHAR(36) NOT NULL,
    [user_id] NVARCHAR(36) NOT NULL,
    [type] NVARCHAR(24) NOT NULL,
    [points] INT NOT NULL,
    [balance_after] INT NOT NULL,
    [reference_type] NVARCHAR(32),
    [reference_id] NVARCHAR(36),
    [note] NVARCHAR(max),
    [expires_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [loyalty_transactions_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [loyalty_transactions_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[categories] (
    [id] NVARCHAR(36) NOT NULL,
    [parent_id] NVARCHAR(36),
    [catalog_type] NVARCHAR(24) NOT NULL,
    [name] NVARCHAR(max) NOT NULL,
    [slug] NVARCHAR(450) NOT NULL,
    [description] NVARCHAR(max),
    [image_url] NVARCHAR(max),
    [banner_url] NVARCHAR(max),
    [display_order] INT NOT NULL CONSTRAINT [categories_display_order_df] DEFAULT 0,
    [is_active] BIT NOT NULL CONSTRAINT [categories_is_active_df] DEFAULT 1,
    [show_on_home] BIT NOT NULL CONSTRAINT [categories_show_on_home_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [categories_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [deleted_at] DATETIME2,
    CONSTRAINT [categories_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [categories_slug_key] UNIQUE NONCLUSTERED ([slug])
);

-- CreateTable
CREATE TABLE [dbo].[products] (
    [id] NVARCHAR(36) NOT NULL,
    [category_id] NVARCHAR(36) NOT NULL,
    [tax_rate_id] NVARCHAR(36),
    [catalog_type] NVARCHAR(24) NOT NULL,
    [name] NVARCHAR(450) NOT NULL,
    [slug] NVARCHAR(450) NOT NULL,
    [short_description] NVARCHAR(max),
    [description] NVARCHAR(max),
    [diet_type] NVARCHAR(24) NOT NULL CONSTRAINT [products_diet_type_df] DEFAULT 'VEG',
    [hsn_code] NVARCHAR(8),
    [kitchen_station] NVARCHAR(24) NOT NULL CONSTRAINT [products_kitchen_station_df] DEFAULT 'FOOD_KITCHEN',
    [prep_time_minutes] INT NOT NULL CONSTRAINT [products_prep_time_minutes_df] DEFAULT 15,
    [is_custom_cake] BIT NOT NULL CONSTRAINT [products_is_custom_cake_df] DEFAULT 0,
    [advance_order_hours] INT NOT NULL CONSTRAINT [products_advance_order_hours_df] DEFAULT 0,
    [is_active] BIT NOT NULL CONSTRAINT [products_is_active_df] DEFAULT 1,
    [is_featured] BIT NOT NULL CONSTRAINT [products_is_featured_df] DEFAULT 0,
    [is_recommended] BIT NOT NULL CONSTRAINT [products_is_recommended_df] DEFAULT 0,
    [available_online] BIT NOT NULL CONSTRAINT [products_available_online_df] DEFAULT 1,
    [available_in_pos] BIT NOT NULL CONSTRAINT [products_available_in_pos_df] DEFAULT 1,
    [max_qty_per_order] INT,
    [tags] NVARCHAR(max) NOT NULL CONSTRAINT [products_tags_df] DEFAULT '[]',
    [rating_average] DECIMAL(3,2) NOT NULL CONSTRAINT [products_rating_average_df] DEFAULT 0,
    [rating_count] INT NOT NULL CONSTRAINT [products_rating_count_df] DEFAULT 0,
    [total_sold] INT NOT NULL CONSTRAINT [products_total_sold_df] DEFAULT 0,
    [display_order] INT NOT NULL CONSTRAINT [products_display_order_df] DEFAULT 0,
    [meta_title] NVARCHAR(70),
    [meta_description] NVARCHAR(160),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [products_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [deleted_at] DATETIME2,
    CONSTRAINT [products_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [products_slug_key] UNIQUE NONCLUSTERED ([slug])
);

-- CreateTable
CREATE TABLE [dbo].[product_images] (
    [id] NVARCHAR(36) NOT NULL,
    [product_id] NVARCHAR(36) NOT NULL,
    [url] NVARCHAR(max) NOT NULL,
    [storage_key] NVARCHAR(max) NOT NULL,
    [alt_text] NVARCHAR(max),
    [display_order] INT NOT NULL CONSTRAINT [product_images_display_order_df] DEFAULT 0,
    [is_primary] BIT NOT NULL CONSTRAINT [product_images_is_primary_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [product_images_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [product_images_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[product_variants] (
    [id] NVARCHAR(36) NOT NULL,
    [product_id] NVARCHAR(36) NOT NULL,
    [name] NVARCHAR(max) NOT NULL,
    [sku] NVARCHAR(40) NOT NULL,
    [barcode] NVARCHAR(32),
    [mrp] DECIMAL(12,2) NOT NULL,
    [selling_price] DECIMAL(12,2) NOT NULL,
    [cost_price] DECIMAL(12,2),
    [weight_grams] INT,
    [serves_people] INT,
    [track_stock] BIT NOT NULL CONSTRAINT [product_variants_track_stock_df] DEFAULT 0,
    [is_default] BIT NOT NULL CONSTRAINT [product_variants_is_default_df] DEFAULT 0,
    [is_active] BIT NOT NULL CONSTRAINT [product_variants_is_active_df] DEFAULT 1,
    [display_order] INT NOT NULL CONSTRAINT [product_variants_display_order_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [product_variants_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [deleted_at] DATETIME2,
    CONSTRAINT [product_variants_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [product_variants_sku_key] UNIQUE NONCLUSTERED ([sku])
);

-- CreateTable
CREATE TABLE [dbo].[product_addons] (
    [id] NVARCHAR(36) NOT NULL,
    [product_id] NVARCHAR(36) NOT NULL,
    [group_name] NVARCHAR(max),
    [name] NVARCHAR(max) NOT NULL,
    [price] DECIMAL(12,2) NOT NULL,
    [diet_type] NVARCHAR(24) NOT NULL CONSTRAINT [product_addons_diet_type_df] DEFAULT 'VEG',
    [max_quantity] INT NOT NULL CONSTRAINT [product_addons_max_quantity_df] DEFAULT 1,
    [is_active] BIT NOT NULL CONSTRAINT [product_addons_is_active_df] DEFAULT 1,
    [display_order] INT NOT NULL CONSTRAINT [product_addons_display_order_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [product_addons_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [deleted_at] DATETIME2,
    CONSTRAINT [product_addons_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[product_availability] (
    [id] NVARCHAR(36) NOT NULL,
    [product_id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [is_available] BIT NOT NULL CONSTRAINT [product_availability_is_available_df] DEFAULT 1,
    [day_of_week] INT,
    [available_from] NVARCHAR(5),
    [available_to] NVARCHAR(5),
    [out_of_stock_until] DATETIME2,
    [daily_limit] INT,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [product_availability_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [product_availability_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[cake_options] (
    [id] NVARCHAR(36) NOT NULL,
    [type] NVARCHAR(24) NOT NULL,
    [name] NVARCHAR(450) NOT NULL,
    [value] NVARCHAR(max),
    [weight_kg] DECIMAL(5,2),
    [price_adjustment] DECIMAL(12,2) NOT NULL CONSTRAINT [cake_options_price_adjustment_df] DEFAULT 0,
    [price_per_kg] DECIMAL(12,2),
    [image_url] NVARCHAR(max),
    [is_active] BIT NOT NULL CONSTRAINT [cake_options_is_active_df] DEFAULT 1,
    [display_order] INT NOT NULL CONSTRAINT [cake_options_display_order_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [cake_options_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [cake_options_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [cake_options_type_name_key] UNIQUE NONCLUSTERED ([type],[name])
);

-- CreateTable
CREATE TABLE [dbo].[banners] (
    [id] NVARCHAR(36) NOT NULL,
    [title] NVARCHAR(max) NOT NULL,
    [subtitle] NVARCHAR(max),
    [image_url] NVARCHAR(max) NOT NULL,
    [mobile_image_url] NVARCHAR(max),
    [placement] NVARCHAR(24) NOT NULL CONSTRAINT [banners_placement_df] DEFAULT 'HOME_HERO',
    [link_type] NVARCHAR(16),
    [link_value] NVARCHAR(max),
    [starts_at] DATETIME2,
    [ends_at] DATETIME2,
    [display_order] INT NOT NULL CONSTRAINT [banners_display_order_df] DEFAULT 0,
    [is_active] BIT NOT NULL CONSTRAINT [banners_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [banners_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [banners_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[wishlist_items] (
    [user_id] NVARCHAR(36) NOT NULL,
    [product_id] NVARCHAR(36) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [wishlist_items_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [wishlist_items_pkey] PRIMARY KEY CLUSTERED ([user_id],[product_id])
);

-- CreateTable
CREATE TABLE [dbo].[customer_reviews] (
    [id] NVARCHAR(36) NOT NULL,
    [user_id] NVARCHAR(36) NOT NULL,
    [product_id] NVARCHAR(36) NOT NULL,
    [order_item_id] NVARCHAR(36),
    [rating] INT NOT NULL,
    [title] NVARCHAR(max),
    [comment] NVARCHAR(max),
    [image_urls] NVARCHAR(max) NOT NULL CONSTRAINT [customer_reviews_image_urls_df] DEFAULT '[]',
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [customer_reviews_status_df] DEFAULT 'PENDING',
    [admin_reply] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [customer_reviews_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [deleted_at] DATETIME2,
    CONSTRAINT [customer_reviews_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[carts] (
    [id] NVARCHAR(36) NOT NULL,
    [user_id] NVARCHAR(36),
    [guest_token] NVARCHAR(450),
    [branch_id] NVARCHAR(36) NOT NULL,
    [coupon_code] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [carts_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [carts_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[cart_items] (
    [id] NVARCHAR(36) NOT NULL,
    [cart_id] NVARCHAR(36) NOT NULL,
    [product_variant_id] NVARCHAR(36) NOT NULL,
    [quantity] INT NOT NULL,
    [addons] NVARCHAR(max) NOT NULL CONSTRAINT [cart_items_addons_df] DEFAULT '[]',
    [cake_customization] NVARCHAR(max),
    [notes] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [cart_items_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [cart_items_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[coupons] (
    [id] NVARCHAR(36) NOT NULL,
    [code] NVARCHAR(320) NOT NULL,
    [title] NVARCHAR(max) NOT NULL,
    [description] NVARCHAR(max),
    [discount_type] NVARCHAR(24) NOT NULL,
    [discount_value] DECIMAL(12,2) NOT NULL,
    [max_discount] DECIMAL(12,2),
    [min_order_value] DECIMAL(12,2) NOT NULL CONSTRAINT [coupons_min_order_value_df] DEFAULT 0,
    [scope] NVARCHAR(24) NOT NULL CONSTRAINT [coupons_scope_df] DEFAULT 'ORDER',
    [first_order_only] BIT NOT NULL CONSTRAINT [coupons_first_order_only_df] DEFAULT 0,
    [usage_limit_total] INT,
    [usage_limit_per_user] INT CONSTRAINT [coupons_usage_limit_per_user_df] DEFAULT 1,
    [used_count] INT NOT NULL CONSTRAINT [coupons_used_count_df] DEFAULT 0,
    [valid_online] BIT NOT NULL CONSTRAINT [coupons_valid_online_df] DEFAULT 1,
    [valid_in_pos] BIT NOT NULL CONSTRAINT [coupons_valid_in_pos_df] DEFAULT 0,
    [is_public] BIT NOT NULL CONSTRAINT [coupons_is_public_df] DEFAULT 1,
    [starts_at] DATETIME2 NOT NULL,
    [expires_at] DATETIME2 NOT NULL,
    [is_active] BIT NOT NULL CONSTRAINT [coupons_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [coupons_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [deleted_at] DATETIME2,
    CONSTRAINT [coupons_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [coupons_code_key] UNIQUE NONCLUSTERED ([code])
);

-- CreateTable
CREATE TABLE [dbo].[coupon_products] (
    [coupon_id] NVARCHAR(36) NOT NULL,
    [product_id] NVARCHAR(36) NOT NULL,
    CONSTRAINT [coupon_products_pkey] PRIMARY KEY CLUSTERED ([coupon_id],[product_id])
);

-- CreateTable
CREATE TABLE [dbo].[coupon_categories] (
    [coupon_id] NVARCHAR(36) NOT NULL,
    [category_id] NVARCHAR(36) NOT NULL,
    CONSTRAINT [coupon_categories_pkey] PRIMARY KEY CLUSTERED ([coupon_id],[category_id])
);

-- CreateTable
CREATE TABLE [dbo].[coupon_usages] (
    [id] NVARCHAR(36) NOT NULL,
    [coupon_id] NVARCHAR(36) NOT NULL,
    [user_id] NVARCHAR(36),
    [order_id] NVARCHAR(36),
    [pos_sale_id] NVARCHAR(36),
    [discount_amount] DECIMAL(12,2) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [coupon_usages_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [coupon_usages_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[orders] (
    [id] NVARCHAR(36) NOT NULL,
    [order_number] NVARCHAR(40) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [customer_id] NVARCHAR(36) NOT NULL,
    [channel] NVARCHAR(24) NOT NULL,
    [fulfillment_type] NVARCHAR(24) NOT NULL,
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [orders_status_df] DEFAULT 'PENDING_PAYMENT',
    [payment_status] NVARCHAR(26) NOT NULL CONSTRAINT [orders_payment_status_df] DEFAULT 'UNPAID',
    [payment_provider] NVARCHAR(24) NOT NULL,
    [address_id] NVARCHAR(36),
    [delivery_address] NVARCHAR(max),
    [delivery_distance_km] DECIMAL(6,2),
    [scheduled_for] DATETIME2,
    [delivery_slot_id] NVARCHAR(36),
    [coupon_id] NVARCHAR(36),
    [coupon_code] NVARCHAR(max),
    [customer_notes] NVARCHAR(max),
    [subtotal] DECIMAL(12,2) NOT NULL,
    [discount_total] DECIMAL(12,2) NOT NULL CONSTRAINT [orders_discount_total_df] DEFAULT 0,
    [loyalty_discount] DECIMAL(12,2) NOT NULL CONSTRAINT [orders_loyalty_discount_df] DEFAULT 0,
    [taxable_amount] DECIMAL(12,2) NOT NULL,
    [cgst_total] DECIMAL(12,2) NOT NULL CONSTRAINT [orders_cgst_total_df] DEFAULT 0,
    [sgst_total] DECIMAL(12,2) NOT NULL CONSTRAINT [orders_sgst_total_df] DEFAULT 0,
    [igst_total] DECIMAL(12,2) NOT NULL CONSTRAINT [orders_igst_total_df] DEFAULT 0,
    [tax_total] DECIMAL(12,2) NOT NULL CONSTRAINT [orders_tax_total_df] DEFAULT 0,
    [delivery_charge] DECIMAL(12,2) NOT NULL CONSTRAINT [orders_delivery_charge_df] DEFAULT 0,
    [packaging_charge] DECIMAL(12,2) NOT NULL CONSTRAINT [orders_packaging_charge_df] DEFAULT 0,
    [customization_charge] DECIMAL(12,2) NOT NULL CONSTRAINT [orders_customization_charge_df] DEFAULT 0,
    [round_off] DECIMAL(12,2) NOT NULL CONSTRAINT [orders_round_off_df] DEFAULT 0,
    [grand_total] DECIMAL(12,2) NOT NULL,
    [amount_paid] DECIMAL(12,2) NOT NULL CONSTRAINT [orders_amount_paid_df] DEFAULT 0,
    [amount_refunded] DECIMAL(12,2) NOT NULL CONSTRAINT [orders_amount_refunded_df] DEFAULT 0,
    [loyalty_points_earned] INT NOT NULL CONSTRAINT [orders_loyalty_points_earned_df] DEFAULT 0,
    [loyalty_points_redeemed] INT NOT NULL CONSTRAINT [orders_loyalty_points_redeemed_df] DEFAULT 0,
    [assigned_staff_id] NVARCHAR(36),
    [delivery_partner_name] NVARCHAR(max),
    [delivery_partner_phone] NVARCHAR(max),
    [cancel_reason] NVARCHAR(max),
    [cancelled_by] NVARCHAR(16),
    [stock_committed_at] DATETIME2,
    [placed_at] DATETIME2,
    [accepted_at] DATETIME2,
    [ready_at] DATETIME2,
    [delivered_at] DATETIME2,
    [cancelled_at] DATETIME2,
    [idempotency_key] NVARCHAR(450) NOT NULL,
    [version] INT NOT NULL CONSTRAINT [orders_version_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [orders_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [orders_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [orders_order_number_key] UNIQUE NONCLUSTERED ([order_number]),
    CONSTRAINT [orders_idempotency_key_key] UNIQUE NONCLUSTERED ([idempotency_key])
);

-- CreateTable
CREATE TABLE [dbo].[order_items] (
    [id] NVARCHAR(36) NOT NULL,
    [order_id] NVARCHAR(36) NOT NULL,
    [product_variant_id] NVARCHAR(36) NOT NULL,
    [product_name] NVARCHAR(max) NOT NULL,
    [variant_name] NVARCHAR(max) NOT NULL,
    [sku] NVARCHAR(40) NOT NULL,
    [hsn_code] NVARCHAR(8),
    [catalog_type] NVARCHAR(24) NOT NULL,
    [kitchen_station] NVARCHAR(24) NOT NULL,
    [quantity] INT NOT NULL,
    [unit_price] DECIMAL(12,2) NOT NULL,
    [addons_total] DECIMAL(12,2) NOT NULL CONSTRAINT [order_items_addons_total_df] DEFAULT 0,
    [customization_charge] DECIMAL(12,2) NOT NULL CONSTRAINT [order_items_customization_charge_df] DEFAULT 0,
    [line_subtotal] DECIMAL(12,2) NOT NULL,
    [discount_amount] DECIMAL(12,2) NOT NULL CONSTRAINT [order_items_discount_amount_df] DEFAULT 0,
    [tax_rate] DECIMAL(5,2) NOT NULL,
    [taxable_amount] DECIMAL(12,2) NOT NULL,
    [cgst_amount] DECIMAL(12,2) NOT NULL CONSTRAINT [order_items_cgst_amount_df] DEFAULT 0,
    [sgst_amount] DECIMAL(12,2) NOT NULL CONSTRAINT [order_items_sgst_amount_df] DEFAULT 0,
    [igst_amount] DECIMAL(12,2) NOT NULL CONSTRAINT [order_items_igst_amount_df] DEFAULT 0,
    [line_total] DECIMAL(12,2) NOT NULL,
    [unit_cost] DECIMAL(12,2),
    [notes] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [order_items_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [order_items_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[order_item_addons] (
    [id] NVARCHAR(36) NOT NULL,
    [order_item_id] NVARCHAR(36) NOT NULL,
    [addon_id] NVARCHAR(36),
    [name] NVARCHAR(max) NOT NULL,
    [unit_price] DECIMAL(12,2) NOT NULL,
    [quantity] INT NOT NULL CONSTRAINT [order_item_addons_quantity_df] DEFAULT 1,
    CONSTRAINT [order_item_addons_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[custom_cake_details] (
    [id] NVARCHAR(36) NOT NULL,
    [order_item_id] NVARCHAR(36) NOT NULL,
    [flavour] NVARCHAR(max) NOT NULL,
    [weight_kg] DECIMAL(5,2) NOT NULL,
    [is_eggless] BIT NOT NULL,
    [shape] NVARCHAR(max) NOT NULL,
    [design] NVARCHAR(max),
    [message_on_cake] NVARCHAR(80),
    [reference_image_url] NVARCHAR(max),
    [instructions] NVARCHAR(max),
    [selected_options] NVARCHAR(max) NOT NULL,
    [customization_charge] DECIMAL(12,2) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [custom_cake_details_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [custom_cake_details_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [custom_cake_details_order_item_id_key] UNIQUE NONCLUSTERED ([order_item_id])
);

-- CreateTable
CREATE TABLE [dbo].[order_status_history] (
    [id] NVARCHAR(36) NOT NULL,
    [order_id] NVARCHAR(36) NOT NULL,
    [from_status] NVARCHAR(24),
    [to_status] NVARCHAR(24) NOT NULL,
    [changed_by_id] NVARCHAR(36),
    [note] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [order_status_history_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [order_status_history_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[payments] (
    [id] NVARCHAR(36) NOT NULL,
    [order_id] NVARCHAR(36) NOT NULL,
    [provider] NVARCHAR(24) NOT NULL,
    [method] NVARCHAR(24),
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [payments_status_df] DEFAULT 'CREATED',
    [amount] DECIMAL(12,2) NOT NULL,
    [currency] NCHAR(3) NOT NULL CONSTRAINT [payments_currency_df] DEFAULT 'INR',
    [razorpay_order_id] NVARCHAR(450),
    [razorpay_payment_id] NVARCHAR(450),
    [signature_verified] BIT NOT NULL CONSTRAINT [payments_signature_verified_df] DEFAULT 0,
    [failure_reason] NVARCHAR(max),
    [collected_by_id] NVARCHAR(36),
    [provider_payload] NVARCHAR(max),
    [paid_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [payments_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [payments_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[payment_webhook_events] (
    [id] NVARCHAR(36) NOT NULL,
    [provider] NVARCHAR(24) NOT NULL,
    [event_id] NVARCHAR(450) NOT NULL,
    [event_type] NVARCHAR(max) NOT NULL,
    [payload] NVARCHAR(max) NOT NULL,
    [processed_at] DATETIME2,
    [error] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [payment_webhook_events_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [payment_webhook_events_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [payment_webhook_events_provider_event_id_key] UNIQUE NONCLUSTERED ([provider],[event_id])
);

-- CreateTable
CREATE TABLE [dbo].[refunds] (
    [id] NVARCHAR(36) NOT NULL,
    [order_id] NVARCHAR(36),
    [payment_id] NVARCHAR(36),
    [pos_sale_id] NVARCHAR(36),
    [amount] DECIMAL(12,2) NOT NULL,
    [reason] NVARCHAR(max) NOT NULL,
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [refunds_status_df] DEFAULT 'REQUESTED',
    [method] NVARCHAR(24),
    [razorpay_refund_id] NVARCHAR(450),
    [items] NVARCHAR(max) NOT NULL CONSTRAINT [refunds_items_df] DEFAULT '[]',
    [credit_note_number] NVARCHAR(40),
    [restock] BIT NOT NULL CONSTRAINT [refunds_restock_df] DEFAULT 0,
    [requested_by_id] NVARCHAR(36),
    [approved_by_id] NVARCHAR(36),
    [processed_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [refunds_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [refunds_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[invoices] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [invoice_number] NVARCHAR(40) NOT NULL,
    [type] NVARCHAR(24) NOT NULL,
    [order_id] NVARCHAR(36),
    [pos_sale_id] NVARCHAR(36),
    [customer_name] NVARCHAR(max),
    [customer_gstin] NVARCHAR(15),
    [place_of_supply] NVARCHAR(2) NOT NULL,
    [taxable_amount] DECIMAL(12,2) NOT NULL,
    [cgst_amount] DECIMAL(12,2) NOT NULL,
    [sgst_amount] DECIMAL(12,2) NOT NULL,
    [igst_amount] DECIMAL(12,2) NOT NULL,
    [total_amount] DECIMAL(12,2) NOT NULL,
    [pdf_url] NVARCHAR(max),
    [issued_at] DATETIME2 NOT NULL CONSTRAINT [invoices_issued_at_df] DEFAULT CURRENT_TIMESTAMP,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [invoices_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [invoices_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [invoices_branch_id_invoice_number_key] UNIQUE NONCLUSTERED ([branch_id],[invoice_number])
);

-- CreateTable
CREATE TABLE [dbo].[inventory_items] (
    [id] NVARCHAR(36) NOT NULL,
    [kind] NVARCHAR(24) NOT NULL,
    [name] NVARCHAR(max) NOT NULL,
    [sku] NVARCHAR(40) NOT NULL,
    [unit] NVARCHAR(24) NOT NULL,
    [product_variant_id] NVARCHAR(36),
    [reorder_level] DECIMAL(14,3) NOT NULL CONSTRAINT [inventory_items_reorder_level_df] DEFAULT 0,
    [reorder_quantity] DECIMAL(14,3),
    [is_perishable] BIT NOT NULL CONSTRAINT [inventory_items_is_perishable_df] DEFAULT 0,
    [shelf_life_hours] INT,
    [near_expiry_hours] INT NOT NULL CONSTRAINT [inventory_items_near_expiry_hours_df] DEFAULT 24,
    [last_purchase_price] DECIMAL(12,4),
    [average_cost] DECIMAL(12,4),
    [is_active] BIT NOT NULL CONSTRAINT [inventory_items_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [inventory_items_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [deleted_at] DATETIME2,
    CONSTRAINT [inventory_items_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [inventory_items_sku_key] UNIQUE NONCLUSTERED ([sku])
);

-- CreateTable
CREATE TABLE [dbo].[ingredients] (
    [id] NVARCHAR(36) NOT NULL,
    [inventory_item_id] NVARCHAR(36) NOT NULL,
    [default_supplier_id] NVARCHAR(36),
    [category] NVARCHAR(max),
    [is_allergen] BIT NOT NULL CONSTRAINT [ingredients_is_allergen_df] DEFAULT 0,
    [contains_egg] BIT NOT NULL CONSTRAINT [ingredients_contains_egg_df] DEFAULT 0,
    [storage_notes] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [ingredients_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [ingredients_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ingredients_inventory_item_id_key] UNIQUE NONCLUSTERED ([inventory_item_id])
);

-- CreateTable
CREATE TABLE [dbo].[stock_levels] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [inventory_item_id] NVARCHAR(36) NOT NULL,
    [quantity_on_hand] DECIMAL(14,3) NOT NULL CONSTRAINT [stock_levels_quantity_on_hand_df] DEFAULT 0,
    [quantity_reserved] DECIMAL(14,3) NOT NULL CONSTRAINT [stock_levels_quantity_reserved_df] DEFAULT 0,
    [version] INT NOT NULL CONSTRAINT [stock_levels_version_df] DEFAULT 0,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [stock_levels_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [stock_levels_branch_id_inventory_item_id_key] UNIQUE NONCLUSTERED ([branch_id],[inventory_item_id])
);

-- CreateTable
CREATE TABLE [dbo].[stock_batches] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [inventory_item_id] NVARCHAR(36) NOT NULL,
    [batch_number] NVARCHAR(32) NOT NULL,
    [manufactured_at] DATETIME2,
    [expires_at] DATETIME2,
    [initial_quantity] DECIMAL(14,3) NOT NULL,
    [quantity_remaining] DECIMAL(14,3) NOT NULL,
    [unit_cost] DECIMAL(12,4),
    [goods_receipt_item_id] NVARCHAR(36),
    [production_batch_id] NVARCHAR(36),
    [is_quarantined] BIT NOT NULL CONSTRAINT [stock_batches_is_quarantined_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [stock_batches_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [stock_batches_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [stock_batches_branch_id_inventory_item_id_batch_number_key] UNIQUE NONCLUSTERED ([branch_id],[inventory_item_id],[batch_number])
);

-- CreateTable
CREATE TABLE [dbo].[stock_movements] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [inventory_item_id] NVARCHAR(36) NOT NULL,
    [batch_id] NVARCHAR(36),
    [type] NVARCHAR(30) NOT NULL,
    [quantity] DECIMAL(14,3) NOT NULL,
    [balance_after] DECIMAL(14,3) NOT NULL,
    [unit_cost] DECIMAL(12,4),
    [reference_type] NVARCHAR(32) NOT NULL,
    [reference_id] NVARCHAR(36),
    [idempotency_key] NVARCHAR(450) NOT NULL,
    [reason] NVARCHAR(max),
    [performed_by_id] NVARCHAR(36),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [stock_movements_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [stock_movements_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [stock_movements_idempotency_key_key] UNIQUE NONCLUSTERED ([idempotency_key])
);

-- CreateTable
CREATE TABLE [dbo].[stock_transfers] (
    [id] NVARCHAR(36) NOT NULL,
    [transfer_number] NVARCHAR(40) NOT NULL,
    [from_branch_id] NVARCHAR(36) NOT NULL,
    [to_branch_id] NVARCHAR(36) NOT NULL,
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [stock_transfers_status_df] DEFAULT 'DRAFT',
    [notes] NVARCHAR(max),
    [created_by_id] NVARCHAR(36),
    [dispatched_at] DATETIME2,
    [received_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [stock_transfers_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [stock_transfers_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [stock_transfers_transfer_number_key] UNIQUE NONCLUSTERED ([transfer_number])
);

-- CreateTable
CREATE TABLE [dbo].[stock_transfer_items] (
    [id] NVARCHAR(36) NOT NULL,
    [transfer_id] NVARCHAR(36) NOT NULL,
    [inventory_item_id] NVARCHAR(36) NOT NULL,
    [quantity] DECIMAL(14,3) NOT NULL,
    [received_quantity] DECIMAL(14,3),
    CONSTRAINT [stock_transfer_items_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [stock_transfer_items_transfer_id_inventory_item_id_key] UNIQUE NONCLUSTERED ([transfer_id],[inventory_item_id])
);

-- CreateTable
CREATE TABLE [dbo].[suppliers] (
    [id] NVARCHAR(36) NOT NULL,
    [name] NVARCHAR(450) NOT NULL,
    [contact_person] NVARCHAR(max),
    [phone] NVARCHAR(max),
    [email] NVARCHAR(max),
    [gstin] NVARCHAR(15),
    [address] NVARCHAR(max),
    [payment_terms_days] INT NOT NULL CONSTRAINT [suppliers_payment_terms_days_df] DEFAULT 0,
    [opening_balance] DECIMAL(12,2) NOT NULL CONSTRAINT [suppliers_opening_balance_df] DEFAULT 0,
    [notes] NVARCHAR(max),
    [is_active] BIT NOT NULL CONSTRAINT [suppliers_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [suppliers_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [deleted_at] DATETIME2,
    CONSTRAINT [suppliers_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[purchase_orders] (
    [id] NVARCHAR(36) NOT NULL,
    [po_number] NVARCHAR(40) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [supplier_id] NVARCHAR(36) NOT NULL,
    [status] NVARCHAR(26) NOT NULL CONSTRAINT [purchase_orders_status_df] DEFAULT 'DRAFT',
    [order_date] DATE NOT NULL CONSTRAINT [purchase_orders_order_date_df] DEFAULT CURRENT_TIMESTAMP,
    [expected_date] DATE,
    [subtotal] DECIMAL(12,2) NOT NULL CONSTRAINT [purchase_orders_subtotal_df] DEFAULT 0,
    [tax_total] DECIMAL(12,2) NOT NULL CONSTRAINT [purchase_orders_tax_total_df] DEFAULT 0,
    [grand_total] DECIMAL(12,2) NOT NULL CONSTRAINT [purchase_orders_grand_total_df] DEFAULT 0,
    [notes] NVARCHAR(max),
    [created_by_id] NVARCHAR(36),
    [approved_by_id] NVARCHAR(36),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [purchase_orders_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [purchase_orders_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [purchase_orders_po_number_key] UNIQUE NONCLUSTERED ([po_number])
);

-- CreateTable
CREATE TABLE [dbo].[purchase_order_items] (
    [id] NVARCHAR(36) NOT NULL,
    [purchase_order_id] NVARCHAR(36) NOT NULL,
    [inventory_item_id] NVARCHAR(36) NOT NULL,
    [quantity] DECIMAL(14,3) NOT NULL,
    [received_quantity] DECIMAL(14,3) NOT NULL CONSTRAINT [purchase_order_items_received_quantity_df] DEFAULT 0,
    [unit_price] DECIMAL(12,4) NOT NULL,
    [tax_rate] DECIMAL(5,2) NOT NULL CONSTRAINT [purchase_order_items_tax_rate_df] DEFAULT 0,
    [line_total] DECIMAL(12,2) NOT NULL,
    CONSTRAINT [purchase_order_items_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [purchase_order_items_purchase_order_id_inventory_item_id_key] UNIQUE NONCLUSTERED ([purchase_order_id],[inventory_item_id])
);

-- CreateTable
CREATE TABLE [dbo].[goods_receipts] (
    [id] NVARCHAR(36) NOT NULL,
    [grn_number] NVARCHAR(40) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [supplier_id] NVARCHAR(36) NOT NULL,
    [purchase_order_id] NVARCHAR(36),
    [received_at] DATETIME2 NOT NULL CONSTRAINT [goods_receipts_received_at_df] DEFAULT CURRENT_TIMESTAMP,
    [received_by_id] NVARCHAR(36),
    [notes] NVARCHAR(max),
    [posted_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [goods_receipts_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [goods_receipts_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [goods_receipts_grn_number_key] UNIQUE NONCLUSTERED ([grn_number])
);

-- CreateTable
CREATE TABLE [dbo].[goods_receipt_items] (
    [id] NVARCHAR(36) NOT NULL,
    [goods_receipt_id] NVARCHAR(36) NOT NULL,
    [inventory_item_id] NVARCHAR(36) NOT NULL,
    [quantity] DECIMAL(14,3) NOT NULL,
    [rejected_quantity] DECIMAL(14,3) NOT NULL CONSTRAINT [goods_receipt_items_rejected_quantity_df] DEFAULT 0,
    [unit_cost] DECIMAL(12,4) NOT NULL,
    [batch_number] NVARCHAR(32),
    [manufactured_at] DATE,
    [expires_at] DATE,
    CONSTRAINT [goods_receipt_items_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[purchase_invoices] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [supplier_id] NVARCHAR(36) NOT NULL,
    [goods_receipt_id] NVARCHAR(36),
    [invoice_number] NVARCHAR(450) NOT NULL,
    [invoice_date] DATE NOT NULL,
    [due_date] DATE,
    [taxable_amount] DECIMAL(12,2) NOT NULL,
    [tax_amount] DECIMAL(12,2) NOT NULL,
    [total_amount] DECIMAL(12,2) NOT NULL,
    [amount_paid] DECIMAL(12,2) NOT NULL CONSTRAINT [purchase_invoices_amount_paid_df] DEFAULT 0,
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [purchase_invoices_status_df] DEFAULT 'UNPAID',
    [document_url] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [purchase_invoices_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [purchase_invoices_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [purchase_invoices_supplier_id_invoice_number_key] UNIQUE NONCLUSTERED ([supplier_id],[invoice_number])
);

-- CreateTable
CREATE TABLE [dbo].[supplier_payments] (
    [id] NVARCHAR(36) NOT NULL,
    [supplier_id] NVARCHAR(36) NOT NULL,
    [amount] DECIMAL(12,2) NOT NULL,
    [method] NVARCHAR(24) NOT NULL,
    [reference] NVARCHAR(max),
    [paid_at] DATETIME2 NOT NULL,
    [notes] NVARCHAR(max),
    [created_by_id] NVARCHAR(36),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [supplier_payments_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [supplier_payments_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[supplier_payment_allocations] (
    [payment_id] NVARCHAR(36) NOT NULL,
    [invoice_id] NVARCHAR(36) NOT NULL,
    [amount] DECIMAL(12,2) NOT NULL,
    CONSTRAINT [supplier_payment_allocations_pkey] PRIMARY KEY CLUSTERED ([payment_id],[invoice_id])
);

-- CreateTable
CREATE TABLE [dbo].[product_recipes] (
    [id] NVARCHAR(36) NOT NULL,
    [product_id] NVARCHAR(36) NOT NULL,
    [product_variant_id] NVARCHAR(36),
    [name] NVARCHAR(max) NOT NULL,
    [version] INT NOT NULL CONSTRAINT [product_recipes_version_df] DEFAULT 1,
    [yield_quantity] DECIMAL(14,3) NOT NULL,
    [yield_unit] NVARCHAR(24) NOT NULL CONSTRAINT [product_recipes_yield_unit_df] DEFAULT 'PIECE',
    [instructions] NVARCHAR(max),
    [is_active] BIT NOT NULL CONSTRAINT [product_recipes_is_active_df] DEFAULT 1,
    [approved_by_id] NVARCHAR(36),
    [approved_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [product_recipes_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [product_recipes_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[recipe_ingredients] (
    [id] NVARCHAR(36) NOT NULL,
    [recipe_id] NVARCHAR(36) NOT NULL,
    [ingredient_id] NVARCHAR(36) NOT NULL,
    [quantity] DECIMAL(14,3) NOT NULL,
    [wastage_percent] DECIMAL(5,2) NOT NULL CONSTRAINT [recipe_ingredients_wastage_percent_df] DEFAULT 0,
    [notes] NVARCHAR(max),
    CONSTRAINT [recipe_ingredients_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [recipe_ingredients_recipe_id_ingredient_id_key] UNIQUE NONCLUSTERED ([recipe_id],[ingredient_id])
);

-- CreateTable
CREATE TABLE [dbo].[production_orders] (
    [id] NVARCHAR(36) NOT NULL,
    [production_number] NVARCHAR(40) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [scheduled_date] DATE NOT NULL,
    [priority] NVARCHAR(24) NOT NULL CONSTRAINT [production_orders_priority_df] DEFAULT 'NORMAL',
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [production_orders_status_df] DEFAULT 'PLANNED',
    [assigned_to_id] NVARCHAR(36),
    [notes] NVARCHAR(max),
    [created_by_id] NVARCHAR(36),
    [started_at] DATETIME2,
    [completed_at] DATETIME2,
    [quality_checked_by_id] NVARCHAR(36),
    [quality_checked_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [production_orders_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [production_orders_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [production_orders_production_number_key] UNIQUE NONCLUSTERED ([production_number])
);

-- CreateTable
CREATE TABLE [dbo].[production_order_items] (
    [id] NVARCHAR(36) NOT NULL,
    [production_order_id] NVARCHAR(36) NOT NULL,
    [product_variant_id] NVARCHAR(36) NOT NULL,
    [recipe_id] NVARCHAR(36),
    [order_item_id] NVARCHAR(36),
    [planned_quantity] DECIMAL(14,3) NOT NULL,
    [produced_quantity] DECIMAL(14,3) NOT NULL CONSTRAINT [production_order_items_produced_quantity_df] DEFAULT 0,
    [rejected_quantity] DECIMAL(14,3) NOT NULL CONSTRAINT [production_order_items_rejected_quantity_df] DEFAULT 0,
    [notes] NVARCHAR(max),
    CONSTRAINT [production_order_items_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[production_batches] (
    [id] NVARCHAR(36) NOT NULL,
    [production_order_item_id] NVARCHAR(36) NOT NULL,
    [batch_number] NVARCHAR(32) NOT NULL,
    [quantity] DECIMAL(14,3) NOT NULL,
    [manufactured_at] DATETIME2 NOT NULL,
    [expires_at] DATETIME2,
    [unit_cost] DECIMAL(12,4),
    [quality_passed] BIT,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [production_batches_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [production_batches_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [production_batches_batch_number_key] UNIQUE NONCLUSTERED ([batch_number])
);

-- CreateTable
CREATE TABLE [dbo].[production_ingredient_usage] (
    [id] NVARCHAR(36) NOT NULL,
    [production_order_item_id] NVARCHAR(36) NOT NULL,
    [inventory_item_id] NVARCHAR(36) NOT NULL,
    [standard_quantity] DECIMAL(14,3) NOT NULL,
    [actual_quantity] DECIMAL(14,3) NOT NULL,
    [recorded_by_id] NVARCHAR(36),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [production_ingredient_usage_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [production_ingredient_usage_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [production_ingredient_usage_production_order_item_id_inventory_item_id_key] UNIQUE NONCLUSTERED ([production_order_item_id],[inventory_item_id])
);

-- CreateTable
CREATE TABLE [dbo].[production_wastage] (
    [id] NVARCHAR(36) NOT NULL,
    [production_order_item_id] NVARCHAR(36),
    [inventory_item_id] NVARCHAR(36) NOT NULL,
    [quantity] DECIMAL(14,3) NOT NULL,
    [reason] NVARCHAR(24) NOT NULL,
    [notes] NVARCHAR(max),
    [cost_amount] DECIMAL(12,2),
    [recorded_by_id] NVARCHAR(36),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [production_wastage_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [production_wastage_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[kitchen_tickets] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [station] NVARCHAR(24) NOT NULL,
    [ticket_number] NVARCHAR(16) NOT NULL,
    [order_id] NVARCHAR(36),
    [pos_sale_id] NVARCHAR(36),
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [kitchen_tickets_status_df] DEFAULT 'QUEUED',
    [priority] NVARCHAR(24) NOT NULL CONSTRAINT [kitchen_tickets_priority_df] DEFAULT 'NORMAL',
    [assigned_to_id] NVARCHAR(36),
    [due_at] DATETIME2,
    [started_at] DATETIME2,
    [ready_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [kitchen_tickets_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [kitchen_tickets_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[kitchen_ticket_items] (
    [id] NVARCHAR(36) NOT NULL,
    [ticket_id] NVARCHAR(36) NOT NULL,
    [order_item_id] NVARCHAR(36),
    [pos_sale_item_id] NVARCHAR(36),
    [name] NVARCHAR(max) NOT NULL,
    [quantity] INT NOT NULL,
    [notes] NVARCHAR(max),
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [kitchen_ticket_items_status_df] DEFAULT 'QUEUED',
    CONSTRAINT [kitchen_ticket_items_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[pos_terminals] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [name] NVARCHAR(max) NOT NULL,
    [code] NVARCHAR(16) NOT NULL,
    [printer_config] NVARCHAR(max) NOT NULL CONSTRAINT [pos_terminals_printer_config_df] DEFAULT '{}',
    [is_active] BIT NOT NULL CONSTRAINT [pos_terminals_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [pos_terminals_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [pos_terminals_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [pos_terminals_branch_id_code_key] UNIQUE NONCLUSTERED ([branch_id],[code])
);

-- CreateTable
CREATE TABLE [dbo].[pos_sessions] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [terminal_id] NVARCHAR(36) NOT NULL,
    [opened_by_id] NVARCHAR(36) NOT NULL,
    [closed_by_id] NVARCHAR(36),
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [pos_sessions_status_df] DEFAULT 'OPEN',
    [opening_cash] DECIMAL(12,2) NOT NULL,
    [expected_cash] DECIMAL(12,2),
    [counted_cash] DECIMAL(12,2),
    [cash_variance] DECIMAL(12,2),
    [closing_summary] NVARCHAR(max),
    [opened_at] DATETIME2 NOT NULL CONSTRAINT [pos_sessions_opened_at_df] DEFAULT CURRENT_TIMESTAMP,
    [closed_at] DATETIME2,
    [notes] NVARCHAR(max),
    CONSTRAINT [pos_sessions_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[pos_sales] (
    [id] NVARCHAR(36) NOT NULL,
    [bill_number] NVARCHAR(40),
    [branch_id] NVARCHAR(36) NOT NULL,
    [session_id] NVARCHAR(36) NOT NULL,
    [cashier_id] NVARCHAR(36) NOT NULL,
    [customer_id] NVARCHAR(36),
    [customer_name] NVARCHAR(max),
    [customer_phone] NVARCHAR(15),
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [pos_sales_status_df] DEFAULT 'HELD',
    [hold_label] NVARCHAR(max),
    [coupon_id] NVARCHAR(36),
    [subtotal] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sales_subtotal_df] DEFAULT 0,
    [discount_total] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sales_discount_total_df] DEFAULT 0,
    [manual_discount_reason] NVARCHAR(max),
    [taxable_amount] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sales_taxable_amount_df] DEFAULT 0,
    [cgst_total] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sales_cgst_total_df] DEFAULT 0,
    [sgst_total] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sales_sgst_total_df] DEFAULT 0,
    [igst_total] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sales_igst_total_df] DEFAULT 0,
    [tax_total] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sales_tax_total_df] DEFAULT 0,
    [round_off] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sales_round_off_df] DEFAULT 0,
    [grand_total] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sales_grand_total_df] DEFAULT 0,
    [amount_tendered] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sales_amount_tendered_df] DEFAULT 0,
    [change_returned] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sales_change_returned_df] DEFAULT 0,
    [amount_refunded] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sales_amount_refunded_df] DEFAULT 0,
    [loyalty_points_earned] INT NOT NULL CONSTRAINT [pos_sales_loyalty_points_earned_df] DEFAULT 0,
    [cancel_reason] NVARCHAR(max),
    [cancel_authorized_by_id] NVARCHAR(36),
    [stock_committed_at] DATETIME2,
    [completed_at] DATETIME2,
    [cancelled_at] DATETIME2,
    [idempotency_key] NVARCHAR(450) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [pos_sales_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [pos_sales_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [pos_sales_idempotency_key_key] UNIQUE NONCLUSTERED ([idempotency_key])
);

-- CreateTable
CREATE TABLE [dbo].[pos_sale_items] (
    [id] NVARCHAR(36) NOT NULL,
    [pos_sale_id] NVARCHAR(36) NOT NULL,
    [product_variant_id] NVARCHAR(36) NOT NULL,
    [product_name] NVARCHAR(max) NOT NULL,
    [variant_name] NVARCHAR(max) NOT NULL,
    [sku] NVARCHAR(40) NOT NULL,
    [hsn_code] NVARCHAR(8),
    [catalog_type] NVARCHAR(24) NOT NULL,
    [kitchen_station] NVARCHAR(24) NOT NULL,
    [quantity] DECIMAL(14,3) NOT NULL,
    [unit_price] DECIMAL(12,2) NOT NULL,
    [addons] NVARCHAR(max) NOT NULL CONSTRAINT [pos_sale_items_addons_df] DEFAULT '[]',
    [line_subtotal] DECIMAL(12,2) NOT NULL,
    [discount_amount] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sale_items_discount_amount_df] DEFAULT 0,
    [tax_rate] DECIMAL(5,2) NOT NULL,
    [taxable_amount] DECIMAL(12,2) NOT NULL,
    [cgst_amount] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sale_items_cgst_amount_df] DEFAULT 0,
    [sgst_amount] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sale_items_sgst_amount_df] DEFAULT 0,
    [igst_amount] DECIMAL(12,2) NOT NULL CONSTRAINT [pos_sale_items_igst_amount_df] DEFAULT 0,
    [line_total] DECIMAL(12,2) NOT NULL,
    [unit_cost] DECIMAL(12,2),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [pos_sale_items_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [pos_sale_items_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[pos_payments] (
    [id] NVARCHAR(36) NOT NULL,
    [pos_sale_id] NVARCHAR(36) NOT NULL,
    [method] NVARCHAR(24) NOT NULL,
    [amount] DECIMAL(12,2) NOT NULL,
    [reference] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [pos_payments_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [pos_payments_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[cash_movements] (
    [id] NVARCHAR(36) NOT NULL,
    [session_id] NVARCHAR(36) NOT NULL,
    [type] NVARCHAR(24) NOT NULL,
    [amount] DECIMAL(12,2) NOT NULL,
    [pos_sale_id] NVARCHAR(36),
    [reason] NVARCHAR(max),
    [performed_by_id] NVARCHAR(36),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [cash_movements_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [cash_movements_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[staff_profiles] (
    [id] NVARCHAR(36) NOT NULL,
    [user_id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [employee_code] NVARCHAR(16) NOT NULL,
    [designation] NVARCHAR(max) NOT NULL,
    [joining_date] DATE,
    [monthly_salary] DECIMAL(12,2),
    [pos_pin_hash] NVARCHAR(max),
    [emergency_contact] NVARCHAR(max),
    [is_active] BIT NOT NULL CONSTRAINT [staff_profiles_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [staff_profiles_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [deleted_at] DATETIME2,
    CONSTRAINT [staff_profiles_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [staff_profiles_user_id_key] UNIQUE NONCLUSTERED ([user_id]),
    CONSTRAINT [staff_profiles_employee_code_key] UNIQUE NONCLUSTERED ([employee_code])
);

-- CreateTable
CREATE TABLE [dbo].[staff_shifts] (
    [id] NVARCHAR(36) NOT NULL,
    [staff_id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [name] NVARCHAR(max),
    [starts_at] DATETIME2 NOT NULL,
    [ends_at] DATETIME2 NOT NULL,
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [staff_shifts_status_df] DEFAULT 'SCHEDULED',
    [notes] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [staff_shifts_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [staff_shifts_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[staff_attendance] (
    [id] NVARCHAR(36) NOT NULL,
    [staff_id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [shift_id] NVARCHAR(36),
    [date] DATE NOT NULL,
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [staff_attendance_status_df] DEFAULT 'PRESENT',
    [check_in_at] DATETIME2,
    [check_out_at] DATETIME2,
    [worked_minutes] INT,
    [notes] NVARCHAR(max),
    [marked_by_id] NVARCHAR(36),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [staff_attendance_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [staff_attendance_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [staff_attendance_staff_id_date_key] UNIQUE NONCLUSTERED ([staff_id],[date])
);

-- CreateTable
CREATE TABLE [dbo].[staff_tasks] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [title] NVARCHAR(max) NOT NULL,
    [description] NVARCHAR(max),
    [assignee_id] NVARCHAR(36),
    [created_by_id] NVARCHAR(36),
    [priority] NVARCHAR(24) NOT NULL CONSTRAINT [staff_tasks_priority_df] DEFAULT 'NORMAL',
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [staff_tasks_status_df] DEFAULT 'TODO',
    [due_at] DATETIME2,
    [completed_at] DATETIME2,
    [reference_type] NVARCHAR(32),
    [reference_id] NVARCHAR(36),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [staff_tasks_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [staff_tasks_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[expense_categories] (
    [id] NVARCHAR(36) NOT NULL,
    [name] NVARCHAR(450) NOT NULL,
    [is_active] BIT NOT NULL CONSTRAINT [expense_categories_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [expense_categories_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [expense_categories_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [expense_categories_name_key] UNIQUE NONCLUSTERED ([name])
);

-- CreateTable
CREATE TABLE [dbo].[expenses] (
    [id] NVARCHAR(36) NOT NULL,
    [branch_id] NVARCHAR(36) NOT NULL,
    [category_id] NVARCHAR(36) NOT NULL,
    [amount] DECIMAL(12,2) NOT NULL,
    [tax_amount] DECIMAL(12,2) NOT NULL CONSTRAINT [expenses_tax_amount_df] DEFAULT 0,
    [expense_date] DATE NOT NULL,
    [method] NVARCHAR(24) NOT NULL,
    [paid_to] NVARCHAR(max),
    [reference] NVARCHAR(max),
    [notes] NVARCHAR(max),
    [receipt_url] NVARCHAR(max),
    [created_by_id] NVARCHAR(36),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [expenses_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    [deleted_at] DATETIME2,
    CONSTRAINT [expenses_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[notifications] (
    [id] NVARCHAR(36) NOT NULL,
    [user_id] NVARCHAR(36),
    [audience] NVARCHAR(48),
    [channel] NVARCHAR(24) NOT NULL,
    [type] NVARCHAR(48) NOT NULL,
    [title] NVARCHAR(max) NOT NULL,
    [body] NVARCHAR(max) NOT NULL,
    [data] NVARCHAR(max),
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [notifications_status_df] DEFAULT 'QUEUED',
    [provider_message_id] NVARCHAR(max),
    [error] NVARCHAR(max),
    [sent_at] DATETIME2,
    [read_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [notifications_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [notifications_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[audit_logs] (
    [id] NVARCHAR(36) NOT NULL,
    [actor_id] NVARCHAR(36),
    [branch_id] NVARCHAR(36),
    [action] NVARCHAR(64) NOT NULL,
    [entity_type] NVARCHAR(48) NOT NULL,
    [entity_id] NVARCHAR(450),
    [before] NVARCHAR(max),
    [after] NVARCHAR(max),
    [ip_address] NVARCHAR(max),
    [user_agent] NVARCHAR(max),
    [request_id] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [audit_logs_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [audit_logs_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [delivery_charge_rules_branch_id_max_distance_km_idx] ON [dbo].[delivery_charge_rules]([branch_id], [max_distance_km]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [users_type_status_idx] ON [dbo].[users]([type], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [users_created_at_idx] ON [dbo].[users]([created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [auth_identities_user_id_idx] ON [dbo].[auth_identities]([user_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [otp_codes_target_purpose_created_at_idx] ON [dbo].[otp_codes]([target], [purpose], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [auth_sessions_user_id_revoked_at_idx] ON [dbo].[auth_sessions]([user_id], [revoked_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [password_reset_tokens_user_id_idx] ON [dbo].[password_reset_tokens]([user_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [device_tokens_user_id_idx] ON [dbo].[device_tokens]([user_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [permissions_module_idx] ON [dbo].[permissions]([module]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [user_roles_role_id_idx] ON [dbo].[user_roles]([role_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [customer_addresses_user_id_idx] ON [dbo].[customer_addresses]([user_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [loyalty_transactions_user_id_created_at_idx] ON [dbo].[loyalty_transactions]([user_id], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [categories_parent_id_display_order_idx] ON [dbo].[categories]([parent_id], [display_order]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [categories_catalog_type_is_active_idx] ON [dbo].[categories]([catalog_type], [is_active]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [products_category_id_is_active_idx] ON [dbo].[products]([category_id], [is_active]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [products_catalog_type_is_active_is_featured_idx] ON [dbo].[products]([catalog_type], [is_active], [is_featured]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [products_total_sold_idx] ON [dbo].[products]([total_sold]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [product_images_product_id_display_order_idx] ON [dbo].[product_images]([product_id], [display_order]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [product_variants_product_id_idx] ON [dbo].[product_variants]([product_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [product_addons_product_id_idx] ON [dbo].[product_addons]([product_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [banners_placement_is_active_display_order_idx] ON [dbo].[banners]([placement], [is_active], [display_order]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [customer_reviews_product_id_status_created_at_idx] ON [dbo].[customer_reviews]([product_id], [status], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [cart_items_cart_id_idx] ON [dbo].[cart_items]([cart_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [coupons_is_active_expires_at_idx] ON [dbo].[coupons]([is_active], [expires_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [coupon_usages_coupon_id_user_id_idx] ON [dbo].[coupon_usages]([coupon_id], [user_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [orders_branch_id_status_created_at_idx] ON [dbo].[orders]([branch_id], [status], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [orders_customer_id_created_at_idx] ON [dbo].[orders]([customer_id], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [orders_branch_id_scheduled_for_idx] ON [dbo].[orders]([branch_id], [scheduled_for]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [orders_created_at_idx] ON [dbo].[orders]([created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [orders_placed_at_idx] ON [dbo].[orders]([placed_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [order_items_order_id_idx] ON [dbo].[order_items]([order_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [order_items_product_variant_id_created_at_idx] ON [dbo].[order_items]([product_variant_id], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [order_item_addons_order_item_id_idx] ON [dbo].[order_item_addons]([order_item_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [order_status_history_order_id_created_at_idx] ON [dbo].[order_status_history]([order_id], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [payments_order_id_idx] ON [dbo].[payments]([order_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [payments_status_created_at_idx] ON [dbo].[payments]([status], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [refunds_order_id_idx] ON [dbo].[refunds]([order_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [refunds_pos_sale_id_idx] ON [dbo].[refunds]([pos_sale_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [refunds_status_created_at_idx] ON [dbo].[refunds]([status], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [invoices_issued_at_idx] ON [dbo].[invoices]([issued_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [inventory_items_kind_is_active_idx] ON [dbo].[inventory_items]([kind], [is_active]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [stock_batches_inventory_item_id_expires_at_idx] ON [dbo].[stock_batches]([inventory_item_id], [expires_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [stock_batches_branch_id_expires_at_idx] ON [dbo].[stock_batches]([branch_id], [expires_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [stock_movements_branch_id_inventory_item_id_created_at_idx] ON [dbo].[stock_movements]([branch_id], [inventory_item_id], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [stock_movements_reference_type_reference_id_idx] ON [dbo].[stock_movements]([reference_type], [reference_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [stock_movements_type_created_at_idx] ON [dbo].[stock_movements]([type], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [suppliers_name_idx] ON [dbo].[suppliers]([name]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [purchase_orders_supplier_id_order_date_idx] ON [dbo].[purchase_orders]([supplier_id], [order_date]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [purchase_orders_branch_id_status_idx] ON [dbo].[purchase_orders]([branch_id], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [goods_receipt_items_goods_receipt_id_idx] ON [dbo].[goods_receipt_items]([goods_receipt_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [purchase_invoices_status_due_date_idx] ON [dbo].[purchase_invoices]([status], [due_date]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [supplier_payments_supplier_id_paid_at_idx] ON [dbo].[supplier_payments]([supplier_id], [paid_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [production_orders_branch_id_scheduled_date_status_idx] ON [dbo].[production_orders]([branch_id], [scheduled_date], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [production_order_items_production_order_id_idx] ON [dbo].[production_order_items]([production_order_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [production_batches_production_order_item_id_idx] ON [dbo].[production_batches]([production_order_item_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [production_wastage_created_at_idx] ON [dbo].[production_wastage]([created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [kitchen_tickets_branch_id_station_status_created_at_idx] ON [dbo].[kitchen_tickets]([branch_id], [station], [status], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [kitchen_ticket_items_ticket_id_idx] ON [dbo].[kitchen_ticket_items]([ticket_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [pos_sessions_branch_id_opened_at_idx] ON [dbo].[pos_sessions]([branch_id], [opened_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [pos_sales_branch_id_status_created_at_idx] ON [dbo].[pos_sales]([branch_id], [status], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [pos_sales_session_id_idx] ON [dbo].[pos_sales]([session_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [pos_sales_customer_id_idx] ON [dbo].[pos_sales]([customer_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [pos_sales_completed_at_idx] ON [dbo].[pos_sales]([completed_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [pos_sales_cashier_id_completed_at_idx] ON [dbo].[pos_sales]([cashier_id], [completed_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [pos_sale_items_pos_sale_id_idx] ON [dbo].[pos_sale_items]([pos_sale_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [pos_sale_items_product_variant_id_created_at_idx] ON [dbo].[pos_sale_items]([product_variant_id], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [pos_payments_pos_sale_id_idx] ON [dbo].[pos_payments]([pos_sale_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [pos_payments_method_created_at_idx] ON [dbo].[pos_payments]([method], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [cash_movements_session_id_created_at_idx] ON [dbo].[cash_movements]([session_id], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [staff_profiles_branch_id_is_active_idx] ON [dbo].[staff_profiles]([branch_id], [is_active]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [staff_shifts_branch_id_starts_at_idx] ON [dbo].[staff_shifts]([branch_id], [starts_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [staff_shifts_staff_id_starts_at_idx] ON [dbo].[staff_shifts]([staff_id], [starts_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [staff_attendance_branch_id_date_idx] ON [dbo].[staff_attendance]([branch_id], [date]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [staff_tasks_assignee_id_status_due_at_idx] ON [dbo].[staff_tasks]([assignee_id], [status], [due_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [staff_tasks_branch_id_status_idx] ON [dbo].[staff_tasks]([branch_id], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [expenses_branch_id_expense_date_idx] ON [dbo].[expenses]([branch_id], [expense_date]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [notifications_user_id_read_at_created_at_idx] ON [dbo].[notifications]([user_id], [read_at], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [notifications_status_created_at_idx] ON [dbo].[notifications]([status], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [audit_logs_entity_type_entity_id_idx] ON [dbo].[audit_logs]([entity_type], [entity_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [audit_logs_actor_id_created_at_idx] ON [dbo].[audit_logs]([actor_id], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [audit_logs_created_at_idx] ON [dbo].[audit_logs]([created_at]);

-- AddForeignKey
ALTER TABLE [dbo].[business_hours] ADD CONSTRAINT [business_hours_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[branch_holidays] ADD CONSTRAINT [branch_holidays_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[delivery_charge_rules] ADD CONSTRAINT [delivery_charge_rules_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[delivery_time_slots] ADD CONSTRAINT [delivery_time_slots_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[document_sequences] ADD CONSTRAINT [document_sequences_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[users] ADD CONSTRAINT [users_referred_by_id_fkey] FOREIGN KEY ([referred_by_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[auth_identities] ADD CONSTRAINT [auth_identities_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[auth_sessions] ADD CONSTRAINT [auth_sessions_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[password_reset_tokens] ADD CONSTRAINT [password_reset_tokens_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[device_tokens] ADD CONSTRAINT [device_tokens_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[user_roles] ADD CONSTRAINT [user_roles_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[user_roles] ADD CONSTRAINT [user_roles_role_id_fkey] FOREIGN KEY ([role_id]) REFERENCES [dbo].[roles]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[user_roles] ADD CONSTRAINT [user_roles_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[user_roles] ADD CONSTRAINT [user_roles_granted_by_id_fkey] FOREIGN KEY ([granted_by_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[role_permissions] ADD CONSTRAINT [role_permissions_role_id_fkey] FOREIGN KEY ([role_id]) REFERENCES [dbo].[roles]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[role_permissions] ADD CONSTRAINT [role_permissions_permission_id_fkey] FOREIGN KEY ([permission_id]) REFERENCES [dbo].[permissions]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[customer_addresses] ADD CONSTRAINT [customer_addresses_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[loyalty_transactions] ADD CONSTRAINT [loyalty_transactions_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[categories] ADD CONSTRAINT [categories_parent_id_fkey] FOREIGN KEY ([parent_id]) REFERENCES [dbo].[categories]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[products] ADD CONSTRAINT [products_category_id_fkey] FOREIGN KEY ([category_id]) REFERENCES [dbo].[categories]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[products] ADD CONSTRAINT [products_tax_rate_id_fkey] FOREIGN KEY ([tax_rate_id]) REFERENCES [dbo].[tax_rates]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[product_images] ADD CONSTRAINT [product_images_product_id_fkey] FOREIGN KEY ([product_id]) REFERENCES [dbo].[products]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[product_variants] ADD CONSTRAINT [product_variants_product_id_fkey] FOREIGN KEY ([product_id]) REFERENCES [dbo].[products]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[product_addons] ADD CONSTRAINT [product_addons_product_id_fkey] FOREIGN KEY ([product_id]) REFERENCES [dbo].[products]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[product_availability] ADD CONSTRAINT [product_availability_product_id_fkey] FOREIGN KEY ([product_id]) REFERENCES [dbo].[products]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[product_availability] ADD CONSTRAINT [product_availability_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[wishlist_items] ADD CONSTRAINT [wishlist_items_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[wishlist_items] ADD CONSTRAINT [wishlist_items_product_id_fkey] FOREIGN KEY ([product_id]) REFERENCES [dbo].[products]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[customer_reviews] ADD CONSTRAINT [customer_reviews_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[customer_reviews] ADD CONSTRAINT [customer_reviews_product_id_fkey] FOREIGN KEY ([product_id]) REFERENCES [dbo].[products]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[customer_reviews] ADD CONSTRAINT [customer_reviews_order_item_id_fkey] FOREIGN KEY ([order_item_id]) REFERENCES [dbo].[order_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[carts] ADD CONSTRAINT [carts_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[carts] ADD CONSTRAINT [carts_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[cart_items] ADD CONSTRAINT [cart_items_cart_id_fkey] FOREIGN KEY ([cart_id]) REFERENCES [dbo].[carts]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[cart_items] ADD CONSTRAINT [cart_items_product_variant_id_fkey] FOREIGN KEY ([product_variant_id]) REFERENCES [dbo].[product_variants]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[coupon_products] ADD CONSTRAINT [coupon_products_coupon_id_fkey] FOREIGN KEY ([coupon_id]) REFERENCES [dbo].[coupons]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[coupon_products] ADD CONSTRAINT [coupon_products_product_id_fkey] FOREIGN KEY ([product_id]) REFERENCES [dbo].[products]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[coupon_categories] ADD CONSTRAINT [coupon_categories_coupon_id_fkey] FOREIGN KEY ([coupon_id]) REFERENCES [dbo].[coupons]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[coupon_categories] ADD CONSTRAINT [coupon_categories_category_id_fkey] FOREIGN KEY ([category_id]) REFERENCES [dbo].[categories]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[coupon_usages] ADD CONSTRAINT [coupon_usages_coupon_id_fkey] FOREIGN KEY ([coupon_id]) REFERENCES [dbo].[coupons]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[coupon_usages] ADD CONSTRAINT [coupon_usages_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[coupon_usages] ADD CONSTRAINT [coupon_usages_order_id_fkey] FOREIGN KEY ([order_id]) REFERENCES [dbo].[orders]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[coupon_usages] ADD CONSTRAINT [coupon_usages_pos_sale_id_fkey] FOREIGN KEY ([pos_sale_id]) REFERENCES [dbo].[pos_sales]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[orders] ADD CONSTRAINT [orders_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[orders] ADD CONSTRAINT [orders_customer_id_fkey] FOREIGN KEY ([customer_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[orders] ADD CONSTRAINT [orders_address_id_fkey] FOREIGN KEY ([address_id]) REFERENCES [dbo].[customer_addresses]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[orders] ADD CONSTRAINT [orders_delivery_slot_id_fkey] FOREIGN KEY ([delivery_slot_id]) REFERENCES [dbo].[delivery_time_slots]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[orders] ADD CONSTRAINT [orders_coupon_id_fkey] FOREIGN KEY ([coupon_id]) REFERENCES [dbo].[coupons]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[orders] ADD CONSTRAINT [orders_assigned_staff_id_fkey] FOREIGN KEY ([assigned_staff_id]) REFERENCES [dbo].[staff_profiles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[order_items] ADD CONSTRAINT [order_items_order_id_fkey] FOREIGN KEY ([order_id]) REFERENCES [dbo].[orders]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[order_items] ADD CONSTRAINT [order_items_product_variant_id_fkey] FOREIGN KEY ([product_variant_id]) REFERENCES [dbo].[product_variants]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[order_item_addons] ADD CONSTRAINT [order_item_addons_order_item_id_fkey] FOREIGN KEY ([order_item_id]) REFERENCES [dbo].[order_items]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[custom_cake_details] ADD CONSTRAINT [custom_cake_details_order_item_id_fkey] FOREIGN KEY ([order_item_id]) REFERENCES [dbo].[order_items]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[order_status_history] ADD CONSTRAINT [order_status_history_order_id_fkey] FOREIGN KEY ([order_id]) REFERENCES [dbo].[orders]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[order_status_history] ADD CONSTRAINT [order_status_history_changed_by_id_fkey] FOREIGN KEY ([changed_by_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[payments] ADD CONSTRAINT [payments_order_id_fkey] FOREIGN KEY ([order_id]) REFERENCES [dbo].[orders]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[refunds] ADD CONSTRAINT [refunds_order_id_fkey] FOREIGN KEY ([order_id]) REFERENCES [dbo].[orders]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[refunds] ADD CONSTRAINT [refunds_payment_id_fkey] FOREIGN KEY ([payment_id]) REFERENCES [dbo].[payments]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[refunds] ADD CONSTRAINT [refunds_pos_sale_id_fkey] FOREIGN KEY ([pos_sale_id]) REFERENCES [dbo].[pos_sales]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[invoices] ADD CONSTRAINT [invoices_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[invoices] ADD CONSTRAINT [invoices_order_id_fkey] FOREIGN KEY ([order_id]) REFERENCES [dbo].[orders]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[invoices] ADD CONSTRAINT [invoices_pos_sale_id_fkey] FOREIGN KEY ([pos_sale_id]) REFERENCES [dbo].[pos_sales]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[inventory_items] ADD CONSTRAINT [inventory_items_product_variant_id_fkey] FOREIGN KEY ([product_variant_id]) REFERENCES [dbo].[product_variants]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ingredients] ADD CONSTRAINT [ingredients_inventory_item_id_fkey] FOREIGN KEY ([inventory_item_id]) REFERENCES [dbo].[inventory_items]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ingredients] ADD CONSTRAINT [ingredients_default_supplier_id_fkey] FOREIGN KEY ([default_supplier_id]) REFERENCES [dbo].[suppliers]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[stock_levels] ADD CONSTRAINT [stock_levels_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[stock_levels] ADD CONSTRAINT [stock_levels_inventory_item_id_fkey] FOREIGN KEY ([inventory_item_id]) REFERENCES [dbo].[inventory_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[stock_batches] ADD CONSTRAINT [stock_batches_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[stock_batches] ADD CONSTRAINT [stock_batches_inventory_item_id_fkey] FOREIGN KEY ([inventory_item_id]) REFERENCES [dbo].[inventory_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[stock_batches] ADD CONSTRAINT [stock_batches_goods_receipt_item_id_fkey] FOREIGN KEY ([goods_receipt_item_id]) REFERENCES [dbo].[goods_receipt_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[stock_batches] ADD CONSTRAINT [stock_batches_production_batch_id_fkey] FOREIGN KEY ([production_batch_id]) REFERENCES [dbo].[production_batches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[stock_movements] ADD CONSTRAINT [stock_movements_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[stock_movements] ADD CONSTRAINT [stock_movements_inventory_item_id_fkey] FOREIGN KEY ([inventory_item_id]) REFERENCES [dbo].[inventory_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[stock_movements] ADD CONSTRAINT [stock_movements_batch_id_fkey] FOREIGN KEY ([batch_id]) REFERENCES [dbo].[stock_batches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[stock_transfers] ADD CONSTRAINT [stock_transfers_from_branch_id_fkey] FOREIGN KEY ([from_branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[stock_transfers] ADD CONSTRAINT [stock_transfers_to_branch_id_fkey] FOREIGN KEY ([to_branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[stock_transfer_items] ADD CONSTRAINT [stock_transfer_items_transfer_id_fkey] FOREIGN KEY ([transfer_id]) REFERENCES [dbo].[stock_transfers]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[stock_transfer_items] ADD CONSTRAINT [stock_transfer_items_inventory_item_id_fkey] FOREIGN KEY ([inventory_item_id]) REFERENCES [dbo].[inventory_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[purchase_orders] ADD CONSTRAINT [purchase_orders_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[purchase_orders] ADD CONSTRAINT [purchase_orders_supplier_id_fkey] FOREIGN KEY ([supplier_id]) REFERENCES [dbo].[suppliers]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[purchase_order_items] ADD CONSTRAINT [purchase_order_items_purchase_order_id_fkey] FOREIGN KEY ([purchase_order_id]) REFERENCES [dbo].[purchase_orders]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[purchase_order_items] ADD CONSTRAINT [purchase_order_items_inventory_item_id_fkey] FOREIGN KEY ([inventory_item_id]) REFERENCES [dbo].[inventory_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[goods_receipts] ADD CONSTRAINT [goods_receipts_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[goods_receipts] ADD CONSTRAINT [goods_receipts_supplier_id_fkey] FOREIGN KEY ([supplier_id]) REFERENCES [dbo].[suppliers]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[goods_receipts] ADD CONSTRAINT [goods_receipts_purchase_order_id_fkey] FOREIGN KEY ([purchase_order_id]) REFERENCES [dbo].[purchase_orders]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[goods_receipt_items] ADD CONSTRAINT [goods_receipt_items_goods_receipt_id_fkey] FOREIGN KEY ([goods_receipt_id]) REFERENCES [dbo].[goods_receipts]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[goods_receipt_items] ADD CONSTRAINT [goods_receipt_items_inventory_item_id_fkey] FOREIGN KEY ([inventory_item_id]) REFERENCES [dbo].[inventory_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[purchase_invoices] ADD CONSTRAINT [purchase_invoices_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[purchase_invoices] ADD CONSTRAINT [purchase_invoices_supplier_id_fkey] FOREIGN KEY ([supplier_id]) REFERENCES [dbo].[suppliers]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[purchase_invoices] ADD CONSTRAINT [purchase_invoices_goods_receipt_id_fkey] FOREIGN KEY ([goods_receipt_id]) REFERENCES [dbo].[goods_receipts]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[supplier_payments] ADD CONSTRAINT [supplier_payments_supplier_id_fkey] FOREIGN KEY ([supplier_id]) REFERENCES [dbo].[suppliers]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[supplier_payment_allocations] ADD CONSTRAINT [supplier_payment_allocations_payment_id_fkey] FOREIGN KEY ([payment_id]) REFERENCES [dbo].[supplier_payments]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[supplier_payment_allocations] ADD CONSTRAINT [supplier_payment_allocations_invoice_id_fkey] FOREIGN KEY ([invoice_id]) REFERENCES [dbo].[purchase_invoices]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[product_recipes] ADD CONSTRAINT [product_recipes_product_id_fkey] FOREIGN KEY ([product_id]) REFERENCES [dbo].[products]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[product_recipes] ADD CONSTRAINT [product_recipes_product_variant_id_fkey] FOREIGN KEY ([product_variant_id]) REFERENCES [dbo].[product_variants]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[recipe_ingredients] ADD CONSTRAINT [recipe_ingredients_recipe_id_fkey] FOREIGN KEY ([recipe_id]) REFERENCES [dbo].[product_recipes]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[recipe_ingredients] ADD CONSTRAINT [recipe_ingredients_ingredient_id_fkey] FOREIGN KEY ([ingredient_id]) REFERENCES [dbo].[ingredients]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[production_orders] ADD CONSTRAINT [production_orders_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[production_orders] ADD CONSTRAINT [production_orders_assigned_to_id_fkey] FOREIGN KEY ([assigned_to_id]) REFERENCES [dbo].[staff_profiles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[production_order_items] ADD CONSTRAINT [production_order_items_production_order_id_fkey] FOREIGN KEY ([production_order_id]) REFERENCES [dbo].[production_orders]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[production_order_items] ADD CONSTRAINT [production_order_items_product_variant_id_fkey] FOREIGN KEY ([product_variant_id]) REFERENCES [dbo].[product_variants]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[production_order_items] ADD CONSTRAINT [production_order_items_recipe_id_fkey] FOREIGN KEY ([recipe_id]) REFERENCES [dbo].[product_recipes]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[production_order_items] ADD CONSTRAINT [production_order_items_order_item_id_fkey] FOREIGN KEY ([order_item_id]) REFERENCES [dbo].[order_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[production_batches] ADD CONSTRAINT [production_batches_production_order_item_id_fkey] FOREIGN KEY ([production_order_item_id]) REFERENCES [dbo].[production_order_items]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[production_ingredient_usage] ADD CONSTRAINT [production_ingredient_usage_production_order_item_id_fkey] FOREIGN KEY ([production_order_item_id]) REFERENCES [dbo].[production_order_items]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[production_ingredient_usage] ADD CONSTRAINT [production_ingredient_usage_inventory_item_id_fkey] FOREIGN KEY ([inventory_item_id]) REFERENCES [dbo].[inventory_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[production_wastage] ADD CONSTRAINT [production_wastage_production_order_item_id_fkey] FOREIGN KEY ([production_order_item_id]) REFERENCES [dbo].[production_order_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[production_wastage] ADD CONSTRAINT [production_wastage_inventory_item_id_fkey] FOREIGN KEY ([inventory_item_id]) REFERENCES [dbo].[inventory_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[kitchen_tickets] ADD CONSTRAINT [kitchen_tickets_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[kitchen_tickets] ADD CONSTRAINT [kitchen_tickets_order_id_fkey] FOREIGN KEY ([order_id]) REFERENCES [dbo].[orders]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[kitchen_tickets] ADD CONSTRAINT [kitchen_tickets_pos_sale_id_fkey] FOREIGN KEY ([pos_sale_id]) REFERENCES [dbo].[pos_sales]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[kitchen_tickets] ADD CONSTRAINT [kitchen_tickets_assigned_to_id_fkey] FOREIGN KEY ([assigned_to_id]) REFERENCES [dbo].[staff_profiles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[kitchen_ticket_items] ADD CONSTRAINT [kitchen_ticket_items_ticket_id_fkey] FOREIGN KEY ([ticket_id]) REFERENCES [dbo].[kitchen_tickets]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[kitchen_ticket_items] ADD CONSTRAINT [kitchen_ticket_items_order_item_id_fkey] FOREIGN KEY ([order_item_id]) REFERENCES [dbo].[order_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[kitchen_ticket_items] ADD CONSTRAINT [kitchen_ticket_items_pos_sale_item_id_fkey] FOREIGN KEY ([pos_sale_item_id]) REFERENCES [dbo].[pos_sale_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[pos_terminals] ADD CONSTRAINT [pos_terminals_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[pos_sessions] ADD CONSTRAINT [pos_sessions_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[pos_sessions] ADD CONSTRAINT [pos_sessions_terminal_id_fkey] FOREIGN KEY ([terminal_id]) REFERENCES [dbo].[pos_terminals]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[pos_sessions] ADD CONSTRAINT [pos_sessions_opened_by_id_fkey] FOREIGN KEY ([opened_by_id]) REFERENCES [dbo].[staff_profiles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[pos_sessions] ADD CONSTRAINT [pos_sessions_closed_by_id_fkey] FOREIGN KEY ([closed_by_id]) REFERENCES [dbo].[staff_profiles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[pos_sales] ADD CONSTRAINT [pos_sales_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[pos_sales] ADD CONSTRAINT [pos_sales_session_id_fkey] FOREIGN KEY ([session_id]) REFERENCES [dbo].[pos_sessions]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[pos_sales] ADD CONSTRAINT [pos_sales_cashier_id_fkey] FOREIGN KEY ([cashier_id]) REFERENCES [dbo].[staff_profiles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[pos_sales] ADD CONSTRAINT [pos_sales_customer_id_fkey] FOREIGN KEY ([customer_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[pos_sales] ADD CONSTRAINT [pos_sales_coupon_id_fkey] FOREIGN KEY ([coupon_id]) REFERENCES [dbo].[coupons]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[pos_sale_items] ADD CONSTRAINT [pos_sale_items_pos_sale_id_fkey] FOREIGN KEY ([pos_sale_id]) REFERENCES [dbo].[pos_sales]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[pos_sale_items] ADD CONSTRAINT [pos_sale_items_product_variant_id_fkey] FOREIGN KEY ([product_variant_id]) REFERENCES [dbo].[product_variants]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[pos_payments] ADD CONSTRAINT [pos_payments_pos_sale_id_fkey] FOREIGN KEY ([pos_sale_id]) REFERENCES [dbo].[pos_sales]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[cash_movements] ADD CONSTRAINT [cash_movements_session_id_fkey] FOREIGN KEY ([session_id]) REFERENCES [dbo].[pos_sessions]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[cash_movements] ADD CONSTRAINT [cash_movements_pos_sale_id_fkey] FOREIGN KEY ([pos_sale_id]) REFERENCES [dbo].[pos_sales]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[staff_profiles] ADD CONSTRAINT [staff_profiles_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[staff_profiles] ADD CONSTRAINT [staff_profiles_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[staff_shifts] ADD CONSTRAINT [staff_shifts_staff_id_fkey] FOREIGN KEY ([staff_id]) REFERENCES [dbo].[staff_profiles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[staff_shifts] ADD CONSTRAINT [staff_shifts_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[staff_attendance] ADD CONSTRAINT [staff_attendance_staff_id_fkey] FOREIGN KEY ([staff_id]) REFERENCES [dbo].[staff_profiles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[staff_attendance] ADD CONSTRAINT [staff_attendance_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[staff_attendance] ADD CONSTRAINT [staff_attendance_shift_id_fkey] FOREIGN KEY ([shift_id]) REFERENCES [dbo].[staff_shifts]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[staff_tasks] ADD CONSTRAINT [staff_tasks_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[staff_tasks] ADD CONSTRAINT [staff_tasks_assignee_id_fkey] FOREIGN KEY ([assignee_id]) REFERENCES [dbo].[staff_profiles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[staff_tasks] ADD CONSTRAINT [staff_tasks_created_by_id_fkey] FOREIGN KEY ([created_by_id]) REFERENCES [dbo].[staff_profiles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[expenses] ADD CONSTRAINT [expenses_branch_id_fkey] FOREIGN KEY ([branch_id]) REFERENCES [dbo].[branches]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[expenses] ADD CONSTRAINT [expenses_category_id_fkey] FOREIGN KEY ([category_id]) REFERENCES [dbo].[expense_categories]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[notifications] ADD CONSTRAINT [notifications_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[audit_logs] ADD CONSTRAINT [audit_logs_actor_id_fkey] FOREIGN KEY ([actor_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Unique keys on nullable columns: like Postgres, any number of rows may leave them empty.
CREATE UNIQUE NONCLUSTERED INDEX [users_email_key] ON [dbo].[users]([email]) WHERE [email] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [users_phone_key] ON [dbo].[users]([phone]) WHERE [phone] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [users_referral_code_key] ON [dbo].[users]([referral_code]) WHERE [referral_code] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [user_roles_user_id_role_id_branch_id_key] ON [dbo].[user_roles]([user_id], [role_id], [branch_id]) WHERE [branch_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [loyalty_transactions_user_id_type_reference_type_reference_id_key] ON [dbo].[loyalty_transactions]([user_id], [type], [reference_type], [reference_id]) WHERE [reference_type] IS NOT NULL AND [reference_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [product_variants_barcode_key] ON [dbo].[product_variants]([barcode]) WHERE [barcode] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [product_availability_product_id_branch_id_day_of_week_key] ON [dbo].[product_availability]([product_id], [branch_id], [day_of_week]) WHERE [day_of_week] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [customer_reviews_order_item_id_key] ON [dbo].[customer_reviews]([order_item_id]) WHERE [order_item_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [carts_guest_token_key] ON [dbo].[carts]([guest_token]) WHERE [guest_token] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [carts_user_id_branch_id_key] ON [dbo].[carts]([user_id], [branch_id]) WHERE [user_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [coupon_usages_order_id_key] ON [dbo].[coupon_usages]([order_id]) WHERE [order_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [coupon_usages_pos_sale_id_key] ON [dbo].[coupon_usages]([pos_sale_id]) WHERE [pos_sale_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [payments_razorpay_order_id_key] ON [dbo].[payments]([razorpay_order_id]) WHERE [razorpay_order_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [payments_razorpay_payment_id_key] ON [dbo].[payments]([razorpay_payment_id]) WHERE [razorpay_payment_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [refunds_razorpay_refund_id_key] ON [dbo].[refunds]([razorpay_refund_id]) WHERE [razorpay_refund_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [inventory_items_product_variant_id_key] ON [dbo].[inventory_items]([product_variant_id]) WHERE [product_variant_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [stock_batches_production_batch_id_key] ON [dbo].[stock_batches]([production_batch_id]) WHERE [production_batch_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [product_recipes_product_id_product_variant_id_version_key] ON [dbo].[product_recipes]([product_id], [product_variant_id], [version]) WHERE [product_variant_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [kitchen_tickets_order_id_station_key] ON [dbo].[kitchen_tickets]([order_id], [station]) WHERE [order_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [kitchen_tickets_pos_sale_id_station_key] ON [dbo].[kitchen_tickets]([pos_sale_id], [station]) WHERE [pos_sale_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [pos_sales_branch_id_bill_number_key] ON [dbo].[pos_sales]([branch_id], [bill_number]) WHERE [bill_number] IS NOT NULL;

-- Business rules carried over from the Postgres schema ---------------------------------------

-- Check constraints
ALTER TABLE [dbo].[customer_reviews] ADD CONSTRAINT [customer_reviews_rating_range] CHECK ([rating] BETWEEN 1 AND 5);
ALTER TABLE [dbo].[cart_items] ADD CONSTRAINT [cart_items_quantity_positive] CHECK ([quantity] > 0);
ALTER TABLE [dbo].[order_items] ADD CONSTRAINT [order_items_quantity_positive] CHECK ([quantity] > 0);
ALTER TABLE [dbo].[pos_sale_items] ADD CONSTRAINT [pos_sale_items_quantity_positive] CHECK ([quantity] > 0);
ALTER TABLE [dbo].[orders] ADD CONSTRAINT [orders_amounts_non_negative] CHECK ([grand_total] >= 0 AND [subtotal] >= 0 AND [discount_total] >= 0 AND [amount_refunded] <= [amount_paid]);
ALTER TABLE [dbo].[pos_sales] ADD CONSTRAINT [pos_sales_amounts_non_negative] CHECK ([grand_total] >= 0 AND [discount_total] >= 0);
ALTER TABLE [dbo].[payments] ADD CONSTRAINT [payments_amount_positive] CHECK ([amount] > 0);
ALTER TABLE [dbo].[pos_payments] ADD CONSTRAINT [pos_payments_amount_positive] CHECK ([amount] > 0);
ALTER TABLE [dbo].[refunds] ADD CONSTRAINT [refunds_amount_positive] CHECK ([amount] > 0);
ALTER TABLE [dbo].[product_variants] ADD CONSTRAINT [product_variants_price_valid] CHECK ([selling_price] >= 0 AND [selling_price] <= [mrp]);
ALTER TABLE [dbo].[coupons] ADD CONSTRAINT [coupons_value_valid] CHECK ([discount_value] > 0 AND ([discount_type] <> 'PERCENTAGE' OR [discount_value] <= 100) AND [expires_at] > [starts_at]);
ALTER TABLE [dbo].[stock_levels] ADD CONSTRAINT [stock_levels_non_negative] CHECK ([quantity_on_hand] >= 0 AND [quantity_reserved] >= 0);
ALTER TABLE [dbo].[stock_batches] ADD CONSTRAINT [stock_batches_remaining_valid] CHECK ([quantity_remaining] >= 0 AND [quantity_remaining] <= [initial_quantity]);
ALTER TABLE [dbo].[stock_movements] ADD CONSTRAINT [stock_movements_quantity_non_zero] CHECK ([quantity] <> 0);
ALTER TABLE [dbo].[business_hours] ADD CONSTRAINT [business_hours_day_valid] CHECK ([day_of_week] BETWEEN 0 AND 6);
ALTER TABLE [dbo].[product_availability] ADD CONSTRAINT [product_availability_day_valid] CHECK ([day_of_week] IS NULL OR [day_of_week] BETWEEN 0 AND 6);
ALTER TABLE [dbo].[product_availability] ADD CONSTRAINT [product_availability_daily_limit_positive] CHECK ([daily_limit] IS NULL OR [daily_limit] > 0);
ALTER TABLE [dbo].[product_addons] ADD CONSTRAINT [product_addons_price_valid] CHECK ([price] >= 0 AND [max_quantity] >= 1);
ALTER TABLE [dbo].[products] ADD CONSTRAINT [products_prep_time_valid] CHECK ([prep_time_minutes] >= 0 AND [advance_order_hours] >= 0 AND ([max_qty_per_order] IS NULL OR [max_qty_per_order] > 0));
ALTER TABLE [dbo].[categories] ADD CONSTRAINT [categories_not_own_parent] CHECK ([parent_id] IS NULL OR [parent_id] <> [id]);
ALTER TABLE [dbo].[cake_options] ADD CONSTRAINT [cake_options_price_valid] CHECK ([price_adjustment] >= 0 AND ([price_per_kg] IS NULL OR [price_per_kg] >= 0));
ALTER TABLE [dbo].[stock_transfers] ADD CONSTRAINT [stock_transfers_distinct_branches] CHECK ([from_branch_id] <> [to_branch_id]);
-- Exactly one source document
ALTER TABLE [dbo].[invoices] ADD CONSTRAINT [invoices_one_source] CHECK ((CASE WHEN [order_id] IS NULL THEN 0 ELSE 1 END) + (CASE WHEN [pos_sale_id] IS NULL THEN 0 ELSE 1 END) = 1);
ALTER TABLE [dbo].[kitchen_tickets] ADD CONSTRAINT [kitchen_tickets_one_source] CHECK ((CASE WHEN [order_id] IS NULL THEN 0 ELSE 1 END) + (CASE WHEN [pos_sale_id] IS NULL THEN 0 ELSE 1 END) = 1);
ALTER TABLE [dbo].[coupon_usages] ADD CONSTRAINT [coupon_usages_one_source] CHECK ((CASE WHEN [order_id] IS NULL THEN 0 ELSE 1 END) + (CASE WHEN [pos_sale_id] IS NULL THEN 0 ELSE 1 END) = 1);
ALTER TABLE [dbo].[refunds] ADD CONSTRAINT [refunds_one_source] CHECK ((CASE WHEN [order_id] IS NULL THEN 0 ELSE 1 END) + (CASE WHEN [pos_sale_id] IS NULL THEN 0 ELSE 1 END) = 1);

-- Partial unique indexes (filtered indexes in SQL Server)
CREATE UNIQUE NONCLUSTERED INDEX [customer_addresses_one_default] ON [dbo].[customer_addresses]([user_id]) WHERE [is_default] = 1 AND [deleted_at] IS NULL;
CREATE UNIQUE NONCLUSTERED INDEX [product_variants_one_default] ON [dbo].[product_variants]([product_id]) WHERE [is_default] = 1 AND [deleted_at] IS NULL;
CREATE UNIQUE NONCLUSTERED INDEX [pos_sessions_one_open_per_terminal] ON [dbo].[pos_sessions]([terminal_id]) WHERE [status] = 'OPEN';
CREATE UNIQUE NONCLUSTERED INDEX [pos_sessions_one_open_per_cashier] ON [dbo].[pos_sessions]([opened_by_id]) WHERE [status] = 'OPEN';
CREATE UNIQUE NONCLUSTERED INDEX [user_roles_global_unique] ON [dbo].[user_roles]([user_id], [role_id]) WHERE [branch_id] IS NULL;
CREATE UNIQUE NONCLUSTERED INDEX [product_recipes_one_active] ON [dbo].[product_recipes]([product_id], [product_variant_id]) WHERE [is_active] = 1 AND [product_variant_id] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [product_recipes_one_active_base] ON [dbo].[product_recipes]([product_id]) WHERE [is_active] = 1 AND [product_variant_id] IS NULL;
CREATE UNIQUE NONCLUSTERED INDEX [product_availability_one_everyday_row] ON [dbo].[product_availability]([product_id], [branch_id]) WHERE [day_of_week] IS NULL;

-- Append-only ledgers: stock movements and audit logs can never be edited or deleted.
EXEC(N'CREATE TRIGGER [dbo].[stock_movements_append_only] ON [dbo].[stock_movements] AFTER UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted) THROW 51000, ''stock_movements is append-only; UPDATE and DELETE are not allowed'', 1;
END');
EXEC(N'CREATE TRIGGER [dbo].[audit_logs_append_only] ON [dbo].[audit_logs] AFTER UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted) THROW 51000, ''audit_logs is append-only; UPDATE and DELETE are not allowed'', 1;
END');


COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

