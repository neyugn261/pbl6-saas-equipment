import scenario from "../../../../scripts/demo/catalogue-walkthrough.json" with { type: "json" };
import appliances from "../../../../scripts/demo/appliance-catalogue.json" with { type: "json" };

export function loadCatalogueDemo(tab) {
  const handover = tab.load("features/equipment/handover-file.ts", {
    "../../../../../scripts/demo/appliance-catalogue.json": appliances,
  });
  return tab.load("features/equipment/catalogue-demo.ts", {
    "../../../../../scripts/demo/catalogue-walkthrough.json": scenario,
    "../../../../../scripts/demo/appliance-catalogue.json": appliances,
    "./handover-file": handover,
  });
}
