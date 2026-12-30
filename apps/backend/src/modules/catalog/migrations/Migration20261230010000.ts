import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261230010000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "addon_group" add column if not exists "image_url" text null, add column if not exists "description_ar" text null, add column if not exists "description_en" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "addon_group" drop column if exists "image_url", drop column if exists "description_ar", drop column if exists "description_en";`);
  }

}
