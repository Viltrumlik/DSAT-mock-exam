"use client";

import { useState } from "react";

import { TabPanel, Tabs } from "@/features/console/ui";
import { OpsPageHeader } from "@/features/ops/OpsPageHeader";

import { MessagesPanel } from "./MessagesPanel";
import { PeoplePanel } from "./PeoplePanel";
import { RegisterPanel } from "./RegisterPanel";
import { StatusPanel } from "./StatusPanel";
import { TasksPanel } from "./TasksPanel";
import { TimeMachinePanel } from "./TimeMachinePanel";

type ToolboxTab = "time" | "people" | "register" | "tasks" | "messages" | "status";

const TABS: { id: ToolboxTab; label: string }[] = [
  { id: "time", label: "Vaqt mashinasi" },
  { id: "people", label: "Odamlar" },
  { id: "register", label: "Davomat" },
  { id: "tasks", label: "Vazifalar" },
  { id: "messages", label: "Xabarlar" },
  { id: "status", label: "Holat" },
];

/**
 * /ops/toolbox — the test copy's tools (only there: NEXT_PUBLIC_STAGING_TOOLBOX=1, and the API answers 404 anywhere
 * else). Payments, freezes and group moves are not here on purpose: they are done in the console itself.
 * The time machine reloads the page when it is done, which lands back on its own tab.
 */
export function ToolboxPage() {
  const [tab, setTab] = useState<ToolboxTab>("time");
  return (
    <div className="flex flex-col gap-5">
      <OpsPageHeader
        section="Test nusxa"
        title="Toolbox"
        description="Nusxa sanasini oldinga surish, test talabalar yaratish, davomat to'ldirish va nusxa yuborgan bo'lishi kerak bo'lgan xabarlarni ko'rish. Har bir amal qayd etiladi."
      />
      <Tabs label="Toolbox bo'limlari" idPrefix="toolbox" tabs={TABS} value={tab} onChange={setTab} />
      <TabPanel idPrefix="toolbox" id={tab}>
        {tab === "time" ? <TimeMachinePanel /> : null}
        {tab === "people" ? <PeoplePanel /> : null}
        {tab === "register" ? <RegisterPanel /> : null}
        {tab === "tasks" ? <TasksPanel /> : null}
        {tab === "messages" ? <MessagesPanel /> : null}
        {tab === "status" ? <StatusPanel /> : null}
      </TabPanel>
    </div>
  );
}
