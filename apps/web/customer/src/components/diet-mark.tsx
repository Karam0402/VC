import { DIET_LABEL, type DietType } from "@erp/api-client";

const COLOR: Record<DietType, string> = { VEG: "border-veg text-veg", VEGAN: "border-veg text-veg", NON_VEG: "border-nonveg text-nonveg", EGG: "border-egg text-egg" };

/** The square-with-dot symbol used on Indian menus and packaging. */
export function DietMark({ diet, className = "" }: { diet: DietType; className?: string }) {
  return (
    <span role="img" aria-label={DIET_LABEL[diet]} title={DIET_LABEL[diet]} className={`inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] ${COLOR[diet]} ${className}`}>
      {diet === "NON_VEG" ? (
        <span className="size-0 border-x-[4px] border-b-[7px] border-x-transparent border-b-current" />
      ) : (
        <span className="size-2 rounded-full bg-current" />
      )}
    </span>
  );
}
