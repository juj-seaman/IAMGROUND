CREATE TABLE "faqs" (
	"id" text PRIMARY KEY,
	"category" text NOT NULL,
	"question" text NOT NULL,
	"question_key" text NOT NULL UNIQUE,
	"answer" text NOT NULL,
	"department" text DEFAULT '' NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"remarks" text DEFAULT '' NOT NULL,
	"aliases" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "faqs_status_check" CHECK ("status" in ('draft', 'published', 'inactive'))
);
--> statement-breakpoint
-- Preserve the existing synthetic MVP FAQs and their question aliases.
INSERT INTO "faqs" ("id", "category", "question", "question_key", "answer", "department", "reference", "phone", "aliases", "status") VALUES
  ('FAQ-01', '접속 환경', 'VDI에 어떻게 접속하나요?', 'vdi에 어떻게 접속하나요', '기관에서 승인한 VDI 접속 프로그램을 열고 업무 계정으로 로그인해 주세요.', '정보화 지원팀', 'VDI 이용 안내 §1 접속 (합성 자료)', '시연용 지원 포털 → VDI 지원 (합성 예시)', ARRAY['vdi 접속 방법', '가상 데스크톱 접속 방법'], 'published'),
  ('FAQ-02', '계정·인증', '업무 계정이 잠겼어요.', '업무 계정이 잠겼어요', '계정이 잠기면 계정 문의 메뉴에서 본인 확인과 잠금 해제를 요청해 주세요.', '계정 관리팀', '업무 계정 안내 §2 잠금 (합성 자료)', '시연용 지원 포털 → 계정 문의 (합성 예시)', ARRAY['계정 잠금 해제 방법', '계정이 잠겼어요'], 'published'),
  ('FAQ-03', '업무시스템', '완료된 전자결재 문서는 어디서 보나요?', '완료된 전자결재 문서는 어디서 보나요', '전자결재의 완료 문서함에서 문서 제목이나 결재일로 검색해 주세요.', '업무시스템 운영팀', '전자결재 안내 §3 문서 조회 (합성 자료)', '시연용 지원 포털 → 전자결재 문의 (합성 예시)', ARRAY['전자결재 완료 문서 조회', '완료된 결재 문서 조회'], 'published')
ON CONFLICT DO NOTHING;
