import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useTranslation } from "react-i18next";
import HeaderControls from "@/components/HeaderControls";
import { ConversationList, filterConversations } from "./ConversationList";
import { MessengerLayout, MessengerEmpty, useWideMessenger } from "./MessengerLayout";

// The inbox. Computers (1024 px and wider): the messenger with the chats in
// its sidebar and "choose a chat" on the right (P27). Tablets and phones: the
// list of chats as its own page.
export default function Messages() {
  const wide = useWideMessenger();
  if (wide) {
    return (
      <MessengerLayout pageHeader>
        <MessengerEmpty />
      </MessengerLayout>
    );
  }
  return <InboxPage />;
}

function InboxPage() {
  const { t } = useTranslation();
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  useEffect(() => {
    async function fetchConversations() {
      try {
        const data = await api.messages.conversations();
        setConversations(data || []);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    fetchConversations();
  }, []);

  return (
    <div className="flex flex-col h-full bg-background">

      {/* Sticky Header */}
      <div className="page-header" data-page-header>
        <div className="page-col-narrow">
          <div className="flex items-center justify-between gap-2 mb-5">
            <h1 className="type-title text-foreground min-w-0 truncate max-[339px]:text-lg">{t("msg_inbox")}</h1>
            <HeaderControls />
          </div>
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-primary pointer-events-none" />
            <Input
              placeholder={t("msg_search")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-12 bg-muted border-none h-14 rounded-2xl text-base font-medium placeholder:text-muted-foreground"
            />
          </div>
        </div>
      </div>

      {/* List */}
      <div className="flex-1 p-4 pt-6 space-y-3 page-col-narrow">
        <ConversationList items={filterConversations(conversations, search, t)} loading={loading} search={search} />
      </div>
    </div>
  );
}
