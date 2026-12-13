export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      account_deletion_jobs: {
        Row: {
          block_acquired: boolean
          block_token: string | null
          created_at: string
          id: string
          last_error: string | null
          lease_epoch: number
          lease_until: string | null
          phase: string
          request_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          block_acquired?: boolean
          block_token?: string | null
          created_at?: string
          id?: string
          last_error?: string | null
          lease_epoch?: number
          lease_until?: string | null
          phase?: string
          request_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          block_acquired?: boolean
          block_token?: string | null
          created_at?: string
          id?: string
          last_error?: string | null
          lease_epoch?: number
          lease_until?: string | null
          phase?: string
          request_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_deletion_jobs_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: true
            referencedRelation: "account_deletion_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      account_deletion_requests: {
        Row: {
          decided_at: string | null
          decided_by: string | null
          email: string | null
          expires_at: string
          full_name: string | null
          id: string
          requested_at: string
          role: string | null
          status: string
          user_id: string
          version: number
          warning_version: number
        }
        ComputedFields: never
        Insert: {
          decided_at?: string | null
          decided_by?: string | null
          email?: string | null
          expires_at: string
          full_name?: string | null
          id?: string
          requested_at?: string
          role?: string | null
          status?: string
          user_id: string
          version?: number
          warning_version: number
        }
        Update: {
          decided_at?: string | null
          decided_by?: string | null
          email?: string | null
          expires_at?: string
          full_name?: string | null
          id?: string
          requested_at?: string
          role?: string | null
          status?: string
          user_id?: string
          version?: number
          warning_version?: number
        }
        Relationships: []
      }
      account_deletion_settings: {
        Row: {
          allowed_user_ids: string[]
          enabled: boolean
          singleton: boolean
          warning_version: number
        }
        ComputedFields: never
        Insert: {
          allowed_user_ids?: string[]
          enabled?: boolean
          singleton?: boolean
          warning_version?: number
        }
        Update: {
          allowed_user_ids?: string[]
          enabled?: boolean
          singleton?: boolean
          warning_version?: number
        }
        Relationships: []
      }
      activities: {
        Row: {
          course_id: string
          created_at: string
          id: string
          instructions: string | null
          kind: string
          lesson_id: string | null
          position: number
          published_at: string | null
          status: Database["public"]["Enums"]["content_status"]
          target_age: number | null
          target_grade: string | null
          target_topic: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          id?: string
          instructions?: string | null
          kind?: string
          lesson_id?: string | null
          position?: number
          published_at?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          target_age?: number | null
          target_grade?: string | null
          target_topic?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          course_id?: string
          created_at?: string
          id?: string
          instructions?: string | null
          kind?: string
          lesson_id?: string | null
          position?: number
          published_at?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          target_age?: number | null
          target_grade?: string | null
          target_topic?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "activities_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
        ]
      }
      activities_backup_1202: {
        Row: {
          course_id: string | null
          created_at: string | null
          id: string | null
          instructions: string | null
          kind: string | null
          lesson_id: string | null
          position: number | null
          published_at: string | null
          status: Database["public"]["Enums"]["content_status"] | null
          target_age: number | null
          target_grade: string | null
          target_topic: string | null
          title: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          course_id?: string | null
          created_at?: string | null
          id?: string | null
          instructions?: string | null
          kind?: string | null
          lesson_id?: string | null
          position?: number | null
          published_at?: string | null
          status?: Database["public"]["Enums"]["content_status"] | null
          target_age?: number | null
          target_grade?: string | null
          target_topic?: string | null
          title?: string | null
          updated_at?: string | null
        }
        Update: {
          course_id?: string | null
          created_at?: string | null
          id?: string | null
          instructions?: string | null
          kind?: string | null
          lesson_id?: string | null
          position?: number | null
          published_at?: string | null
          status?: Database["public"]["Enums"]["content_status"] | null
          target_age?: number | null
          target_grade?: string | null
          target_topic?: string | null
          title?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      admin_messages: {
        Row: {
          active: boolean
          audience: string
          body: string
          created_at: string
          created_by: string
          id: string
          image_path: string | null
          kind: string
          recipient_id: string | null
          recipient_label: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          audience: string
          body: string
          created_at?: string
          created_by: string
          id?: string
          image_path?: string | null
          kind?: string
          recipient_id?: string | null
          recipient_label?: string | null
        }
        Update: {
          active?: boolean
          audience?: string
          body?: string
          created_at?: string
          created_by?: string
          id?: string
          image_path?: string | null
          kind?: string
          recipient_id?: string | null
          recipient_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "admin_messages_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_messages_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_messages_backup_1201: {
        Row: {
          active: boolean | null
          audience: string | null
          body: string | null
          created_at: string | null
          created_by: string | null
          id: string | null
          image_path: string | null
          kind: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          audience?: string | null
          body?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string | null
          image_path?: string | null
          kind?: string | null
        }
        Update: {
          active?: boolean | null
          audience?: string | null
          body?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string | null
          image_path?: string | null
          kind?: string | null
        }
        Relationships: []
      }
      admin_permissions: {
        Row: {
          granted_by: string
          permission: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_by: string
          permission: string
          updated_at?: string
          user_id: string
        }
        Update: {
          granted_by?: string
          permission?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_permissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_permissions_backup_1130: {
        Row: {
          granted_by: string | null
          permission: string | null
          updated_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          granted_by?: string | null
          permission?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          granted_by?: string | null
          permission?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      ai_credit_grants: {
        Row: {
          created_at: string
          granted_by: string | null
          id: string
          note: string
          source: string
          teacher_id: string
          units: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          granted_by?: string | null
          id?: string
          note?: string
          source: string
          teacher_id: string
          units: number
        }
        Update: {
          created_at?: string
          granted_by?: string | null
          id?: string
          note?: string
          source?: string
          teacher_id?: string
          units?: number
        }
        Relationships: [
          {
            foreignKeyName: "ai_credit_grants_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_grants_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_feedback: {
        Row: {
          course_id: string
          created_at: string
          decision: string
          id: string
          question_id: string | null
          reason: string | null
          snapshot: Json | null
          teacher_id: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          decision: string
          id?: string
          question_id?: string | null
          reason?: string | null
          snapshot?: Json | null
          teacher_id?: string
        }
        Update: {
          course_id?: string
          created_at?: string
          decision?: string
          id?: string
          question_id?: string | null
          reason?: string | null
          snapshot?: Json | null
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_feedback_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_feedback_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_jobs: {
        Row: {
          attempts: number
          course_id: string
          created_at: string
          created_by: string
          document_id: string | null
          error: string | null
          finished_at: string | null
          id: string
          job_type: string
          model: string | null
          provider: string | null
          result: Json | null
          retry_at: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["job_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          course_id: string
          created_at?: string
          created_by?: string
          document_id?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          job_type: string
          model?: string | null
          provider?: string | null
          result?: Json | null
          retry_at?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["job_status"]
          updated_at?: string
        }
        Update: {
          attempts?: number
          course_id?: string
          created_at?: string
          created_by?: string
          document_id?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          job_type?: string
          model?: string | null
          provider?: string | null
          result?: Json | null
          retry_at?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["job_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_jobs_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_jobs_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_topup_requests: {
        Row: {
          amount_egp: number
          created_at: string
          credit_grant_id: string | null
          currency: string
          id: string
          note: string
          review_note: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          teacher_id: string
          units: number
        }
        ComputedFields: never
        Insert: {
          amount_egp: number
          created_at?: string
          credit_grant_id?: string | null
          currency?: string
          id?: string
          note?: string
          review_note?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          teacher_id: string
          units: number
        }
        Update: {
          amount_egp?: number
          created_at?: string
          credit_grant_id?: string | null
          currency?: string
          id?: string
          note?: string
          review_note?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          teacher_id?: string
          units?: number
        }
        Relationships: [
          {
            foreignKeyName: "ai_topup_requests_credit_grant_id_fkey"
            columns: ["credit_grant_id"]
            isOneToOne: false
            referencedRelation: "ai_credit_grants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_topup_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_topup_requests_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage_events: {
        Row: {
          created_at: string
          credit_units: number
          id: string
          kind: string
          plan_id: string
          plan_units: number
          ref: string
          refunded_at: string | null
          teacher_id: string
          units: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credit_units: number
          id?: string
          kind: string
          plan_id: string
          plan_units: number
          ref?: string
          refunded_at?: string | null
          teacher_id: string
          units: number
          window_start: string
        }
        Update: {
          created_at?: string
          credit_units?: number
          id?: string
          kind?: string
          plan_id?: string
          plan_units?: number
          ref?: string
          refunded_at?: string | null
          teacher_id?: string
          units?: number
          window_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_events_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      answers: {
        Row: {
          attempt_id: string
          created_at: string
          id: string
          is_correct: boolean | null
          question_id: string
          response: Json | null
          score: number | null
          student_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_id: string
          created_at?: string
          id?: string
          is_correct?: boolean | null
          question_id: string
          response?: Json | null
          score?: number | null
          student_id: string
        }
        Update: {
          attempt_id?: string
          created_at?: string
          id?: string
          is_correct?: boolean | null
          question_id?: string
          response?: Json | null
          score?: number | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "answers_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: false
            referencedRelation: "attempts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_knowledge: {
        Row: {
          audience: string[]
          created_at: string
          enabled: boolean
          id: string
          links: string[]
          questions_ar: string[]
          questions_en: string[]
          screens: string[]
          slug: string
          sort_order: number
          steps_ar: string[]
          steps_en: string[]
          title_ar: string
          title_en: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string[]
          created_at?: string
          enabled?: boolean
          id?: string
          links?: string[]
          questions_ar?: string[]
          questions_en?: string[]
          screens?: string[]
          slug: string
          sort_order?: number
          steps_ar?: string[]
          steps_en?: string[]
          title_ar: string
          title_en?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          audience?: string[]
          created_at?: string
          enabled?: boolean
          id?: string
          links?: string[]
          questions_ar?: string[]
          questions_en?: string[]
          screens?: string[]
          slug?: string
          sort_order?: number
          steps_ar?: string[]
          steps_en?: string[]
          title_ar?: string
          title_en?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      assistant_knowledge_audit: {
        Row: {
          action: string
          actor_id: string | null
          after_row: Json | null
          before_row: Json | null
          created_at: string
          entry_id: string | null
          id: number
          slug: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          after_row?: Json | null
          before_row?: Json | null
          created_at?: string
          entry_id?: string | null
          id?: number
          slug: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          after_row?: Json | null
          before_row?: Json | null
          created_at?: string
          entry_id?: string | null
          id?: number
          slug?: string
        }
        Relationships: []
      }
      attempts: {
        Row: {
          activity_id: string
          commented_at: string | null
          course_id: string
          created_at: string
          id: string
          max_score: number | null
          score: number | null
          started_at: string
          student_id: string
          submitted_at: string | null
          teacher_comment: string | null
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          commented_at?: string | null
          course_id: string
          created_at?: string
          id?: string
          max_score?: number | null
          score?: number | null
          started_at?: string
          student_id: string
          submitted_at?: string | null
          teacher_comment?: string | null
        }
        Update: {
          activity_id?: string
          commented_at?: string | null
          course_id?: string
          created_at?: string
          id?: string
          max_score?: number | null
          score?: number | null
          started_at?: string
          student_id?: string
          submitted_at?: string | null
          teacher_comment?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attempts_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attempts_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      attempts_backup_1202: {
        Row: {
          activity_id: string | null
          commented_at: string | null
          course_id: string | null
          created_at: string | null
          id: string | null
          max_score: number | null
          score: number | null
          started_at: string | null
          student_id: string | null
          submitted_at: string | null
          teacher_comment: string | null
        }
        ComputedFields: never
        Insert: {
          activity_id?: string | null
          commented_at?: string | null
          course_id?: string | null
          created_at?: string | null
          id?: string | null
          max_score?: number | null
          score?: number | null
          started_at?: string | null
          student_id?: string | null
          submitted_at?: string | null
          teacher_comment?: string | null
        }
        Update: {
          activity_id?: string | null
          commented_at?: string | null
          course_id?: string | null
          created_at?: string | null
          id?: string | null
          max_score?: number | null
          score?: number | null
          started_at?: string | null
          student_id?: string | null
          submitted_at?: string | null
          teacher_comment?: string | null
        }
        Relationships: []
      }
      blocked_accounts: {
        Row: {
          block_token: string
          blocked_at: string
          blocked_by: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          block_token?: string
          blocked_at?: string
          blocked_by: string
          user_id: string
        }
        Update: {
          block_token?: string
          blocked_at?: string
          blocked_by?: string
          user_id?: string
        }
        Relationships: []
      }
      class_members: {
        Row: {
          class_id: string
          created_at: string
          id: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          class_id: string
          created_at?: string
          id?: string
          student_id: string
        }
        Update: {
          class_id?: string
          created_at?: string
          id?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "class_members_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      classes: {
        Row: {
          created_at: string
          grade_level: string | null
          id: string
          name: string
          org_id: string | null
          teacher_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          grade_level?: string | null
          id?: string
          name: string
          org_id?: string | null
          teacher_id?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          grade_level?: string | null
          id?: string
          name?: string
          org_id?: string | null
          teacher_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "classes_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      code_redeem_attempts: {
        Row: {
          failures: number
          kind: string
          locked_until: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          failures?: number
          kind: string
          locked_until?: string | null
          user_id: string
        }
        Update: {
          failures?: number
          kind?: string
          locked_until?: string | null
          user_id?: string
        }
        Relationships: []
      }
      content_items: {
        Row: {
          body: string | null
          confidence: number | null
          course_id: string
          created_at: string
          id: string
          kind: string
          lesson_id: string
          position: number
          source_document_id: string | null
          source_page: number | null
          status: Database["public"]["Enums"]["content_status"]
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          confidence?: number | null
          course_id: string
          created_at?: string
          id?: string
          kind?: string
          lesson_id: string
          position?: number
          source_document_id?: string | null
          source_page?: number | null
          status?: Database["public"]["Enums"]["content_status"]
          title?: string | null
          updated_at?: string
        }
        Update: {
          body?: string | null
          confidence?: number | null
          course_id?: string
          created_at?: string
          id?: string
          kind?: string
          lesson_id?: string
          position?: number
          source_document_id?: string | null
          source_page?: number | null
          status?: Database["public"]["Enums"]["content_status"]
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "content_items_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_items_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_items_source_document_id_fkey"
            columns: ["source_document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      course_attendance: {
        Row: {
          course_id: string
          marked_by: string
          session_date: string
          status: string
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          marked_by?: string
          session_date: string
          status: string
          student_id: string
          updated_at?: string
        }
        Update: {
          course_id?: string
          marked_by?: string
          session_date?: string
          status?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_attendance_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      course_codes_backup_1130: {
        Row: {
          backed_up_at: string | null
          course_id: string | null
          old_join_code: string | null
          teacher_id: string | null
          title: string | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          course_id?: string | null
          old_join_code?: string | null
          teacher_id?: string | null
          title?: string | null
        }
        Update: {
          backed_up_at?: string | null
          course_id?: string | null
          old_join_code?: string | null
          teacher_id?: string | null
          title?: string | null
        }
        Relationships: []
      }
      course_groups: {
        Row: {
          course_id: string
          created_at: string
          id: string
          name: string
          position: number
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          id?: string
          name: string
          position?: number
        }
        Update: {
          course_id?: string
          created_at?: string
          id?: string
          name?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "course_groups_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      course_materials: {
        Row: {
          course_id: string
          created_at: string
          created_by: string
          description: string | null
          file_name: string | null
          id: string
          kind: string
          link_url: string | null
          mime_type: string | null
          size_bytes: number | null
          status: string
          storage_path: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          created_by?: string
          description?: string | null
          file_name?: string | null
          id?: string
          kind: string
          link_url?: string | null
          mime_type?: string | null
          size_bytes?: number | null
          status?: string
          storage_path?: string | null
          title: string
        }
        Update: {
          course_id?: string
          created_at?: string
          created_by?: string
          description?: string | null
          file_name?: string | null
          id?: string
          kind?: string
          link_url?: string | null
          mime_type?: string | null
          size_bytes?: number | null
          status?: string
          storage_path?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_materials_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      course_plan_info: {
        Row: {
          academic_year: string
          class_name: string
          course_id: string
          created_at: string
          group_name: string
          subject_name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          academic_year?: string
          class_name?: string
          course_id: string
          created_at?: string
          group_name?: string
          subject_name?: string
          updated_at?: string
        }
        Update: {
          academic_year?: string
          class_name?: string
          course_id?: string
          created_at?: string
          group_name?: string
          subject_name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_plan_info_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: true
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      course_plans: {
        Row: {
          course_id: string
          created_at: string
          end_date: string
          period: string
          review_per_unit: boolean
          schedule: NonNullable<Json>
          sessions_per_period: number
          start_date: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          end_date: string
          period?: string
          review_per_unit?: boolean
          schedule?: NonNullable<Json>
          sessions_per_period?: number
          start_date: string
          updated_at?: string
        }
        Update: {
          course_id?: string
          created_at?: string
          end_date?: string
          period?: string
          review_per_unit?: boolean
          schedule?: NonNullable<Json>
          sessions_per_period?: number
          start_date?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_plans_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: true
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      course_plans_backup_1129: {
        Row: {
          course_id: string | null
          created_at: string | null
          end_date: string | null
          period: string | null
          review_per_unit: boolean | null
          schedule: Json | null
          sessions_per_period: number | null
          start_date: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          course_id?: string | null
          created_at?: string | null
          end_date?: string | null
          period?: string | null
          review_per_unit?: boolean | null
          schedule?: Json | null
          sessions_per_period?: number | null
          start_date?: string | null
          updated_at?: string | null
        }
        Update: {
          course_id?: string | null
          created_at?: string | null
          end_date?: string | null
          period?: string | null
          review_per_unit?: boolean | null
          schedule?: Json | null
          sessions_per_period?: number | null
          start_date?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      course_term_plans: {
        Row: {
          course_id: string
          created_at: string
          end_date: string
          period: string
          review_per_unit: boolean
          schedule: NonNullable<Json>
          session_minutes: number
          sessions_per_period: number
          start_date: string
          term: number
          unit_ids: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          end_date: string
          period?: string
          review_per_unit?: boolean
          schedule?: NonNullable<Json>
          session_minutes?: number
          sessions_per_period?: number
          start_date: string
          term: number
          unit_ids?: string[]
          updated_at?: string
        }
        Update: {
          course_id?: string
          created_at?: string
          end_date?: string
          period?: string
          review_per_unit?: boolean
          schedule?: NonNullable<Json>
          session_minutes?: number
          sessions_per_period?: number
          start_date?: string
          term?: number
          unit_ids?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_term_plans_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          content_language: string
          cover_color: string | null
          created_at: string
          description: string | null
          grade_level: string | null
          id: string
          join_code: string | null
          org_id: string | null
          status: Database["public"]["Enums"]["course_status"]
          subject: string | null
          teacher_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content_language?: string
          cover_color?: string | null
          created_at?: string
          description?: string | null
          grade_level?: string | null
          id?: string
          join_code?: string | null
          org_id?: string | null
          status?: Database["public"]["Enums"]["course_status"]
          subject?: string | null
          teacher_id?: string
          title: string
          updated_at?: string
        }
        Update: {
          content_language?: string
          cover_color?: string | null
          created_at?: string
          description?: string | null
          grade_level?: string | null
          id?: string
          join_code?: string | null
          org_id?: string | null
          status?: Database["public"]["Enums"]["course_status"]
          subject?: string | null
          teacher_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "courses_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      curriculum_cache: {
        Row: {
          content_hash: string
          course_id: string
          created_at: string
          structure: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          content_hash: string
          course_id: string
          created_at?: string
          structure: NonNullable<Json>
        }
        Update: {
          content_hash?: string
          course_id?: string
          created_at?: string
          structure?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "curriculum_cache_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      departed_accounts: {
        Row: {
          cleanup_done: boolean
          committed: boolean
          email: string | null
          full_name: string | null
          left_at: string
          role: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cleanup_done?: boolean
          committed?: boolean
          email?: string | null
          full_name?: string | null
          left_at?: string
          role?: string | null
          user_id: string
        }
        Update: {
          cleanup_done?: boolean
          committed?: boolean
          email?: string | null
          full_name?: string | null
          left_at?: string
          role?: string | null
          user_id?: string
        }
        Relationships: []
      }
      departed_audit_history: {
        Row: {
          archived_at: string
          counterpart_name: string | null
          id: string
          relation: string
          row_id: string
          snapshot: NonNullable<Json>
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string
          counterpart_name?: string | null
          id?: string
          relation: string
          row_id: string
          snapshot: NonNullable<Json>
          source: string
          user_id: string
        }
        Update: {
          archived_at?: string
          counterpart_name?: string | null
          id?: string
          relation?: string
          row_id?: string
          snapshot?: NonNullable<Json>
          source?: string
          user_id?: string
        }
        Relationships: []
      }
      documents: {
        Row: {
          category: Database["public"]["Enums"]["doc_category"]
          course_id: string
          created_at: string
          file_name: string
          id: string
          mime_type: string | null
          page_count: number | null
          processing_error: string | null
          processing_status: Database["public"]["Enums"]["doc_status"]
          size_bytes: number | null
          storage_path: string
          updated_at: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          category?: Database["public"]["Enums"]["doc_category"]
          course_id: string
          created_at?: string
          file_name: string
          id?: string
          mime_type?: string | null
          page_count?: number | null
          processing_error?: string | null
          processing_status?: Database["public"]["Enums"]["doc_status"]
          size_bytes?: number | null
          storage_path: string
          updated_at?: string
          uploaded_by?: string
        }
        Update: {
          category?: Database["public"]["Enums"]["doc_category"]
          course_id?: string
          created_at?: string
          file_name?: string
          id?: string
          mime_type?: string | null
          page_count?: number | null
          processing_error?: string | null
          processing_status?: Database["public"]["Enums"]["doc_status"]
          size_bytes?: number | null
          storage_path?: string
          updated_at?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "documents_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      draft_cleanup_backup: {
        Row: {
          deleted_at: string
          id: string
          kind: string
          row_data: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          deleted_at?: string
          id?: string
          kind: string
          row_data: NonNullable<Json>
        }
        Update: {
          deleted_at?: string
          id?: string
          kind?: string
          row_data?: NonNullable<Json>
        }
        Relationships: []
      }
      enrollments: {
        Row: {
          class_id: string | null
          course_id: string
          created_at: string
          group_id: string | null
          id: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          class_id?: string | null
          course_id: string
          created_at?: string
          group_id?: string | null
          id?: string
          student_id: string
        }
        Update: {
          class_id?: string | null
          course_id?: string
          created_at?: string
          group_id?: string | null
          id?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "enrollments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enrollments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enrollments_group_same_course_fk"
            columns: ["course_id", "group_id"]
            isOneToOne: false
            referencedRelation: "course_groups"
            referencedColumns: ["course_id", "id"]
          },
        ]
      }
      group_publications: {
        Row: {
          course_id: string
          group_id: string
          item_id: string
          item_type: string
          published_at: string
          published_by: string | null
        }
        ComputedFields: never
        Insert: {
          course_id: string
          group_id: string
          item_id: string
          item_type: string
          published_at?: string
          published_by?: string | null
        }
        Update: {
          course_id?: string
          group_id?: string
          item_id?: string
          item_type?: string
          published_at?: string
          published_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "group_publications_course_id_group_id_fkey"
            columns: ["course_id", "group_id"]
            isOneToOne: false
            referencedRelation: "course_groups"
            referencedColumns: ["course_id", "id"]
          },
        ]
      }
      invite_codes: {
        Row: {
          admin_permissions: string[] | null
          code: string
          course_id: string | null
          created_at: string
          expires_at: string
          group_id: string | null
          id: string
          issued_by: string
          label: string | null
          plan_days: number | null
          plan_id: string | null
          revoked_at: string | null
          role: Database["public"]["Enums"]["app_role"]
          student_id: string | null
          used_at: string | null
          used_by: string | null
        }
        ComputedFields: never
        Insert: {
          admin_permissions?: string[] | null
          code: string
          course_id?: string | null
          created_at?: string
          expires_at?: string
          group_id?: string | null
          id?: string
          issued_by: string
          label?: string | null
          plan_days?: number | null
          plan_id?: string | null
          revoked_at?: string | null
          role: Database["public"]["Enums"]["app_role"]
          student_id?: string | null
          used_at?: string | null
          used_by?: string | null
        }
        Update: {
          admin_permissions?: string[] | null
          code?: string
          course_id?: string | null
          created_at?: string
          expires_at?: string
          group_id?: string | null
          id?: string
          issued_by?: string
          label?: string | null
          plan_days?: number | null
          plan_id?: string | null
          revoked_at?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          student_id?: string | null
          used_at?: string | null
          used_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invite_codes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invite_codes_group_same_course_fk"
            columns: ["course_id", "group_id"]
            isOneToOne: false
            referencedRelation: "course_groups"
            referencedColumns: ["course_id", "id"]
          },
          {
            foreignKeyName: "invite_codes_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invite_codes_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invite_codes_used_by_fkey"
            columns: ["used_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      join_requests: {
        Row: {
          course_id: string | null
          created_at: string
          decided_at: string | null
          id: string
          message: string | null
          requested_by: string
          status: string
          student_id: string
          student_name: string | null
          subject: string | null
          teacher_id: string
        }
        ComputedFields: never
        Insert: {
          course_id?: string | null
          created_at?: string
          decided_at?: string | null
          id?: string
          message?: string | null
          requested_by: string
          status?: string
          student_id: string
          student_name?: string | null
          subject?: string | null
          teacher_id: string
        }
        Update: {
          course_id?: string | null
          created_at?: string
          decided_at?: string | null
          id?: string
          message?: string | null
          requested_by?: string
          status?: string
          student_id?: string
          student_name?: string | null
          subject?: string | null
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "join_requests_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_presentations: {
        Row: {
          course_id: string
          created_at: string
          created_by: string
          id: string
          language: string
          lesson_id: string
          published_at: string | null
          slides: NonNullable<Json>
          status: Database["public"]["Enums"]["content_status"]
          style: string
          title: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          created_by: string
          id?: string
          language?: string
          lesson_id: string
          published_at?: string | null
          slides?: NonNullable<Json>
          status?: Database["public"]["Enums"]["content_status"]
          style?: string
          title: string
        }
        Update: {
          course_id?: string
          created_at?: string
          created_by?: string
          id?: string
          language?: string
          lesson_id?: string
          published_at?: string | null
          slides?: NonNullable<Json>
          status?: Database["public"]["Enums"]["content_status"]
          style?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "lesson_presentations_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_presentations_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
        ]
      }
      lessons: {
        Row: {
          confidence: number | null
          course_id: string
          created_at: string
          id: string
          position: number
          source_document_id: string | null
          source_page: number | null
          source_quote: string | null
          status: Database["public"]["Enums"]["content_status"]
          summary: string | null
          title: string
          unit_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          course_id: string
          created_at?: string
          id?: string
          position?: number
          source_document_id?: string | null
          source_page?: number | null
          source_quote?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          summary?: string | null
          title: string
          unit_id: string
          updated_at?: string
        }
        Update: {
          confidence?: number | null
          course_id?: string
          created_at?: string
          id?: string
          position?: number
          source_document_id?: string | null
          source_page?: number | null
          source_quote?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          summary?: string | null
          title?: string
          unit_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lessons_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lessons_source_document_id_fkey"
            columns: ["source_document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lessons_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      link_codes_backup_1130: {
        Row: {
          backed_up_at: string | null
          old_code: string | null
          student_id: string | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          old_code?: string | null
          student_id?: string | null
        }
        Update: {
          backed_up_at?: string | null
          old_code?: string | null
          student_id?: string | null
        }
        Relationships: []
      }
      mastery_records: {
        Row: {
          correct_count: number
          course_id: string
          created_at: string
          evidence_count: number
          id: string
          mastery: number
          objective_id: string | null
          skill: string | null
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          correct_count?: number
          course_id: string
          created_at?: string
          evidence_count?: number
          id?: string
          mastery?: number
          objective_id?: string | null
          skill?: string | null
          student_id: string
          updated_at?: string
        }
        Update: {
          correct_count?: number
          course_id?: string
          created_at?: string
          evidence_count?: number
          id?: string
          mastery?: number
          objective_id?: string | null
          skill?: string | null
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mastery_records_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mastery_records_objective_id_fkey"
            columns: ["objective_id"]
            isOneToOne: false
            referencedRelation: "objectives"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          kind: string
          link: string | null
          read_at: string | null
          ref_id: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          kind?: string
          link?: string | null
          read_at?: string | null
          ref_id?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          kind?: string
          link?: string | null
          read_at?: string | null
          ref_id?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      objectives: {
        Row: {
          code: string | null
          confidence: number | null
          course_id: string
          created_at: string
          description: string
          id: string
          lesson_id: string | null
          skill: string | null
          source_document_id: string | null
          source_page: number | null
          source_quote: string | null
          status: Database["public"]["Enums"]["content_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          confidence?: number | null
          course_id: string
          created_at?: string
          description: string
          id?: string
          lesson_id?: string | null
          skill?: string | null
          source_document_id?: string | null
          source_page?: number | null
          source_quote?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          updated_at?: string
        }
        Update: {
          code?: string | null
          confidence?: number | null
          course_id?: string
          created_at?: string
          description?: string
          id?: string
          lesson_id?: string | null
          skill?: string | null
          source_document_id?: string | null
          source_page?: number | null
          source_quote?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "objectives_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "objectives_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "objectives_source_document_id_fkey"
            columns: ["source_document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          id: string
          org_id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          org_id: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          created_by: string
          id: string
          name: string
          slug: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string
          id?: string
          name: string
          slug?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          name?: string
          slug?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      parent_links: {
        Row: {
          created_at: string
          id: string
          parent_id: string
          status: Database["public"]["Enums"]["link_status"]
          student_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          parent_id: string
          status?: Database["public"]["Enums"]["link_status"]
          student_id: string
        }
        Update: {
          created_at?: string
          id?: string
          parent_id?: string
          status?: Database["public"]["Enums"]["link_status"]
          student_id?: string
        }
        Relationships: []
      }
      password_reset_audit: {
        Row: {
          actor_id: string
          created_at: string
          id: string
          phone: string | null
          request_id: string | null
          target_user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          id?: string
          phone?: string | null
          request_id?: string | null
          target_user_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          id?: string
          phone?: string | null
          request_id?: string | null
          target_user_id?: string
        }
        Relationships: []
      }
      plan_lesson_status: {
        Row: {
          course_id: string
          done_at: string
          item_key: string
          marked_by: string
          term: number
        }
        ComputedFields: never
        Insert: {
          course_id: string
          done_at?: string
          item_key: string
          marked_by?: string
          term: number
        }
        Update: {
          course_id?: string
          done_at?: string
          item_key?: string
          marked_by?: string
          term?: number
        }
        Relationships: [
          {
            foreignKeyName: "plan_lesson_status_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_centers: {
        Row: {
          active: boolean
          added_by_teacher: boolean
          address: string
          area: string
          created_at: string
          created_by: string | null
          governorate: string
          id: string
          import_batch: string | null
          name: string
          phone: string | null
          source: string
          source_seen_on: string | null
          source_url: string | null
          subjects: string[]
          updated_at: string
          verified: boolean
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          added_by_teacher?: boolean
          address: string
          area?: string
          created_at?: string
          created_by?: string | null
          governorate: string
          id?: string
          import_batch?: string | null
          name: string
          phone?: string | null
          source?: string
          source_seen_on?: string | null
          source_url?: string | null
          subjects?: string[]
          updated_at?: string
          verified?: boolean
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          active?: boolean
          added_by_teacher?: boolean
          address?: string
          area?: string
          created_at?: string
          created_by?: string | null
          governorate?: string
          id?: string
          import_batch?: string | null
          name?: string
          phone?: string | null
          source?: string
          source_seen_on?: string | null
          source_url?: string | null
          subjects?: string[]
          updated_at?: string
          verified?: boolean
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: []
      }
      platform_news: {
        Row: {
          body_ar: string
          body_en: string
          category: string
          created_at: string
          id: string
          published: boolean
          title_ar: string
          title_en: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body_ar: string
          body_en?: string
          category?: string
          created_at?: string
          id?: string
          published?: boolean
          title_ar: string
          title_en?: string
          updated_at?: string
        }
        Update: {
          body_ar?: string
          body_en?: string
          category?: string
          created_at?: string
          id?: string
          published?: boolean
          title_ar?: string
          title_en?: string
          updated_at?: string
        }
        Relationships: []
      }
      platform_owners: {
        Row: {
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      platform_plan_overrides: {
        Row: {
          features_ar: string[]
          features_en: string[]
          id: string
          name_ar: string
          name_en: string
          price_egp: number
          price_sar: number
          price_usd: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          features_ar?: string[]
          features_en?: string[]
          id: string
          name_ar?: string
          name_en?: string
          price_egp?: number
          price_sar?: number
          price_usd?: number
          updated_at?: string
        }
        Update: {
          features_ar?: string[]
          features_en?: string[]
          id?: string
          name_ar?: string
          name_en?: string
          price_egp?: number
          price_sar?: number
          price_usd?: number
          updated_at?: string
        }
        Relationships: []
      }
      platform_settings: {
        Row: {
          announcement_ar: string
          announcement_en: string
          assistant_avatar_url: string
          hero_body_ar: string
          hero_body_en: string
          hero_tagline_ar: string
          hero_tagline_en: string
          id: string
          support_whatsapp: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          announcement_ar?: string
          announcement_en?: string
          assistant_avatar_url?: string
          hero_body_ar?: string
          hero_body_en?: string
          hero_tagline_ar?: string
          hero_tagline_en?: string
          id: string
          support_whatsapp?: string
          updated_at?: string
        }
        Update: {
          announcement_ar?: string
          announcement_en?: string
          assistant_avatar_url?: string
          hero_body_ar?: string
          hero_body_en?: string
          hero_tagline_ar?: string
          hero_tagline_en?: string
          id?: string
          support_whatsapp?: string
          updated_at?: string
        }
        Relationships: []
      }
      platform_subjects: {
        Row: {
          active: boolean
          id: string
          name_ar: string
          name_en: string
          position: number
          subject_key: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          id?: string
          name_ar: string
          name_en: string
          position?: number
          subject_key: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          id?: string
          name_ar?: string
          name_en?: string
          position?: number
          subject_key?: string
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          must_change_password: boolean
          phone: string | null
          ui_locale: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          must_change_password?: boolean
          phone?: string | null
          ui_locale?: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          must_change_password?: boolean
          phone?: string | null
          ui_locale?: string
          updated_at?: string
        }
        Relationships: []
      }
      questions: {
        Row: {
          activity_id: string
          confidence: number | null
          correct_answer: Json | null
          course_id: string
          created_at: string
          difficulty: string
          explanation: string | null
          id: string
          image_path: string | null
          kind: string
          objective_id: string | null
          options: Json | null
          points: number
          position: number
          source_document_id: string | null
          source_page: number | null
          source_quote: string | null
          status: Database["public"]["Enums"]["content_status"]
          stem: string
          updated_at: string
          verification: Json | null
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          confidence?: number | null
          correct_answer?: Json | null
          course_id: string
          created_at?: string
          difficulty?: string
          explanation?: string | null
          id?: string
          image_path?: string | null
          kind?: string
          objective_id?: string | null
          options?: Json | null
          points?: number
          position?: number
          source_document_id?: string | null
          source_page?: number | null
          source_quote?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          stem: string
          updated_at?: string
          verification?: Json | null
        }
        Update: {
          activity_id?: string
          confidence?: number | null
          correct_answer?: Json | null
          course_id?: string
          created_at?: string
          difficulty?: string
          explanation?: string | null
          id?: string
          image_path?: string | null
          kind?: string
          objective_id?: string | null
          options?: Json | null
          points?: number
          position?: number
          source_document_id?: string | null
          source_page?: number | null
          source_quote?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          stem?: string
          updated_at?: string
          verification?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "questions_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_objective_id_fkey"
            columns: ["objective_id"]
            isOneToOne: false
            referencedRelation: "objectives"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_source_document_id_fkey"
            columns: ["source_document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      questions_backup_1202: {
        Row: {
          activity_id: string | null
          confidence: number | null
          correct_answer: Json | null
          course_id: string | null
          created_at: string | null
          difficulty: string | null
          explanation: string | null
          id: string | null
          image_path: string | null
          kind: string | null
          objective_id: string | null
          options: Json | null
          points: number | null
          position: number | null
          source_document_id: string | null
          source_page: number | null
          source_quote: string | null
          status: Database["public"]["Enums"]["content_status"] | null
          stem: string | null
          updated_at: string | null
          verification: Json | null
        }
        ComputedFields: never
        Insert: {
          activity_id?: string | null
          confidence?: number | null
          correct_answer?: Json | null
          course_id?: string | null
          created_at?: string | null
          difficulty?: string | null
          explanation?: string | null
          id?: string | null
          image_path?: string | null
          kind?: string | null
          objective_id?: string | null
          options?: Json | null
          points?: number | null
          position?: number | null
          source_document_id?: string | null
          source_page?: number | null
          source_quote?: string | null
          status?: Database["public"]["Enums"]["content_status"] | null
          stem?: string | null
          updated_at?: string | null
          verification?: Json | null
        }
        Update: {
          activity_id?: string | null
          confidence?: number | null
          correct_answer?: Json | null
          course_id?: string | null
          created_at?: string | null
          difficulty?: string | null
          explanation?: string | null
          id?: string | null
          image_path?: string | null
          kind?: string | null
          objective_id?: string | null
          options?: Json | null
          points?: number | null
          position?: number | null
          source_document_id?: string | null
          source_page?: number | null
          source_quote?: string | null
          status?: Database["public"]["Enums"]["content_status"] | null
          stem?: string | null
          updated_at?: string | null
          verification?: Json | null
        }
        Relationships: []
      }
      questions_backup_1202b: {
        Row: {
          activity_id: string | null
          confidence: number | null
          correct_answer: Json | null
          course_id: string | null
          created_at: string | null
          difficulty: string | null
          explanation: string | null
          id: string | null
          image_path: string | null
          kind: string | null
          objective_id: string | null
          options: Json | null
          points: number | null
          position: number | null
          source_document_id: string | null
          source_page: number | null
          source_quote: string | null
          status: Database["public"]["Enums"]["content_status"] | null
          stem: string | null
          updated_at: string | null
          verification: Json | null
        }
        ComputedFields: never
        Insert: {
          activity_id?: string | null
          confidence?: number | null
          correct_answer?: Json | null
          course_id?: string | null
          created_at?: string | null
          difficulty?: string | null
          explanation?: string | null
          id?: string | null
          image_path?: string | null
          kind?: string | null
          objective_id?: string | null
          options?: Json | null
          points?: number | null
          position?: number | null
          source_document_id?: string | null
          source_page?: number | null
          source_quote?: string | null
          status?: Database["public"]["Enums"]["content_status"] | null
          stem?: string | null
          updated_at?: string | null
          verification?: Json | null
        }
        Update: {
          activity_id?: string | null
          confidence?: number | null
          correct_answer?: Json | null
          course_id?: string | null
          created_at?: string | null
          difficulty?: string | null
          explanation?: string | null
          id?: string | null
          image_path?: string | null
          kind?: string | null
          objective_id?: string | null
          options?: Json | null
          points?: number | null
          position?: number | null
          source_document_id?: string | null
          source_page?: number | null
          source_quote?: string | null
          status?: Database["public"]["Enums"]["content_status"] | null
          stem?: string | null
          updated_at?: string | null
          verification?: Json | null
        }
        Relationships: []
      }
      register_attempts: {
        Row: {
          failures: number
          locked_until: string | null
          phone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          failures?: number
          locked_until?: string | null
          phone: string
          updated_at?: string
        }
        Update: {
          failures?: number
          locked_until?: string | null
          phone?: string
          updated_at?: string
        }
        Relationships: []
      }
      reset_requests: {
        Row: {
          created_at: string
          id: string
          note: string | null
          phone: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          note?: string | null
          phone: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          note?: string | null
          phone?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "reset_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      retake_grants: {
        Row: {
          activity_id: string
          consumed_at: string | null
          created_at: string
          granted_by: string
          id: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          consumed_at?: string | null
          created_at?: string
          granted_by: string
          id?: string
          student_id: string
        }
        Update: {
          activity_id?: string
          consumed_at?: string | null
          created_at?: string
          granted_by?: string
          id?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "retake_grants_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
        ]
      }
      role_audit: {
        Row: {
          actor_id: string
          created_at: string
          granted: boolean
          id: string
          role: Database["public"]["Enums"]["app_role"]
          target_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          granted: boolean
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          target_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          granted?: boolean
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          target_id?: string
        }
        Relationships: []
      }
      role_choices: {
        Row: {
          chosen_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chosen_at?: string
          user_id: string
        }
        Update: {
          chosen_at?: string
          user_id?: string
        }
        Relationships: []
      }
      source_chunks: {
        Row: {
          chunk_index: number
          content: string
          course_id: string
          created_at: string
          document_id: string
          embedding: string | null
          id: string
          page_number: number
        }
        ComputedFields: never
        Insert: {
          chunk_index: number
          content: string
          course_id: string
          created_at?: string
          document_id: string
          embedding?: string | null
          id?: string
          page_number: number
        }
        Update: {
          chunk_index?: number
          content?: string
          course_id?: string
          created_at?: string
          document_id?: string
          embedding?: string | null
          id?: string
          page_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "source_chunks_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "source_chunks_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      source_pages: {
        Row: {
          created_at: string
          document_id: string
          id: string
          needs_ocr: boolean
          page_number: number
          text_content: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          document_id: string
          id?: string
          needs_ocr?: boolean
          page_number: number
          text_content?: string | null
        }
        Update: {
          created_at?: string
          document_id?: string
          id?: string
          needs_ocr?: boolean
          page_number?: number
          text_content?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "source_pages_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      student_link_codes: {
        Row: {
          code: string
          created_at: string
          expires_at: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          expires_at?: string
          student_id: string
        }
        Update: {
          code?: string
          created_at?: string
          expires_at?: string
          student_id?: string
        }
        Relationships: []
      }
      teacher_access_periods: {
        Row: {
          billing_cycle: string | null
          created_at: string
          ends_at: string
          granted_by: string
          id: string
          kind: string
          plan_id: string
          reason: string
          starts_at: string
          teacher_id: string
        }
        ComputedFields: never
        Insert: {
          billing_cycle?: string | null
          created_at?: string
          ends_at: string
          granted_by: string
          id?: string
          kind: string
          plan_id: string
          reason?: string
          starts_at: string
          teacher_id: string
        }
        Update: {
          billing_cycle?: string | null
          created_at?: string
          ends_at?: string
          granted_by?: string
          id?: string
          kind?: string
          plan_id?: string
          reason?: string
          starts_at?: string
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "teacher_access_periods_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_access_periods_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      teacher_centers: {
        Row: {
          address: string
          area: string
          center_id: string | null
          created_at: string
          governorate: string
          id: string
          name: string
          teacher_id: string
        }
        ComputedFields: never
        Insert: {
          address: string
          area?: string
          center_id?: string | null
          created_at?: string
          governorate: string
          id?: string
          name: string
          teacher_id: string
        }
        Update: {
          address?: string
          area?: string
          center_id?: string | null
          created_at?: string
          governorate?: string
          id?: string
          name?: string
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "teacher_centers_center_id_fkey"
            columns: ["center_id"]
            isOneToOne: false
            referencedRelation: "platform_centers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_centers_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "teacher_listings"
            referencedColumns: ["teacher_id"]
          },
        ]
      }
      teacher_groups: {
        Row: {
          center_id: string | null
          created_at: string
          end_hour: number
          group_label: string | null
          id: string
          mode: string
          seats_free: number
          seats_total: number
          start_hour: number
          teacher_id: string
          weekdays: number[]
        }
        ComputedFields: never
        Insert: {
          center_id?: string | null
          created_at?: string
          end_hour: number
          group_label?: string | null
          id?: string
          mode: string
          seats_free?: number
          seats_total?: number
          start_hour: number
          teacher_id?: string
          weekdays: number[]
        }
        Update: {
          center_id?: string | null
          created_at?: string
          end_hour?: number
          group_label?: string | null
          id?: string
          mode?: string
          seats_free?: number
          seats_total?: number
          start_hour?: number
          teacher_id?: string
          weekdays?: number[]
        }
        Relationships: [
          {
            foreignKeyName: "teacher_groups_center_id_fkey"
            columns: ["center_id"]
            isOneToOne: false
            referencedRelation: "teacher_centers"
            referencedColumns: ["id"]
          },
        ]
      }
      teacher_listings: {
        Row: {
          bio: string | null
          created_at: string
          display_name: string
          grade_levels: string | null
          is_listed: boolean
          photo_path: string | null
          subjects: string[]
          teacher_id: string
          teaches_at_center: boolean
          teaches_in_person: boolean
          teaches_online: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bio?: string | null
          created_at?: string
          display_name: string
          grade_levels?: string | null
          is_listed?: boolean
          photo_path?: string | null
          subjects?: string[]
          teacher_id: string
          teaches_at_center?: boolean
          teaches_in_person?: boolean
          teaches_online?: boolean
          updated_at?: string
        }
        Update: {
          bio?: string | null
          created_at?: string
          display_name?: string
          grade_levels?: string | null
          is_listed?: boolean
          photo_path?: string | null
          subjects?: string[]
          teacher_id?: string
          teaches_at_center?: boolean
          teaches_in_person?: boolean
          teaches_online?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      teacher_renewal_requests: {
        Row: {
          access_period_id: string | null
          billing_cycle: string
          created_at: string
          id: string
          plan_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          teacher_id: string
        }
        ComputedFields: never
        Insert: {
          access_period_id?: string | null
          billing_cycle?: string
          created_at?: string
          id?: string
          plan_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          teacher_id: string
        }
        Update: {
          access_period_id?: string | null
          billing_cycle?: string
          created_at?: string
          id?: string
          plan_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "teacher_renewal_requests_access_period_id_fkey"
            columns: ["access_period_id"]
            isOneToOne: false
            referencedRelation: "teacher_access_periods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_renewal_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_renewal_requests_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      units: {
        Row: {
          confidence: number | null
          course_id: string
          created_at: string
          description: string | null
          id: string
          position: number
          source_document_id: string | null
          source_page: number | null
          status: Database["public"]["Enums"]["content_status"]
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          course_id: string
          created_at?: string
          description?: string | null
          id?: string
          position?: number
          source_document_id?: string | null
          source_page?: number | null
          status?: Database["public"]["Enums"]["content_status"]
          title: string
          updated_at?: string
        }
        Update: {
          confidence?: number | null
          course_id?: string
          created_at?: string
          description?: string | null
          id?: string
          position?: number
          source_document_id?: string | null
          source_page?: number | null
          status?: Database["public"]["Enums"]["content_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "units_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "units_source_document_id_fkey"
            columns: ["source_document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      zeko_answer_stats: {
        Row: {
          day: string
          matcher: number
          model: number
          rate_limited: number
          refused: number
          router_junk: number
          router_provider: string
          router_skipped: number
          router_slow: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          day: string
          matcher?: number
          model?: number
          rate_limited?: number
          refused?: number
          router_junk?: number
          router_provider?: string
          router_skipped?: number
          router_slow?: number
          updated_at?: string
        }
        Update: {
          day?: string
          matcher?: number
          model?: number
          rate_limited?: number
          refused?: number
          router_junk?: number
          router_provider?: string
          router_skipped?: number
          router_slow?: number
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_teacher_center: {
        Args: {
          _address: string
          _area: string
          _governorate: string
          _name: string
        }
        Returns: string
      }
      admin_delete_account: { Args: { _user_id: string }; Returns: string }
      admin_groups: { Args: { _search?: string }; Returns: Json }
      admin_invite_codes: {
        Args: Record<PropertyKey, never>
        Returns: {
          admin_permissions: string[]
          code: string
          created_at: string
          expires_at: string
          id: string
          label: string
          plan_days: number
          plan_id: string
          revoked_at: string
          role: Database["public"]["Enums"]["app_role"]
          used_at: string
          used_by_name: string
          used_by_phone: string
        }[]
      }
      admin_list_accounts: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          full_name: string
          is_blocked: boolean
          is_owner: boolean
          phone: string
          roles: string[]
          user_id: string
        }[]
      }
      admin_list_users: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          full_name: string
          is_owner: boolean
          roles: string[]
          user_id: string
        }[]
      }
      admin_people: { Args: { _search?: string }; Returns: Json }
      admin_reports: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_reset_requests: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          has_account: boolean
          id: string
          note: string
          person_id: string
          person_name: string
          phone: string
          reviewed_at: string
          status: string
        }[]
      }
      admin_set_blocked: {
        Args: { _blocked: boolean; _user_id: string }
        Returns: undefined
      }
      admin_set_role: {
        Args: {
          _grant: boolean
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: undefined
      }
      admin_student_report: { Args: { _student_id: string }; Returns: Json }
      admin_subscription_teachers: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          full_name: string
          user_id: string
        }[]
      }
      ai_current_window: {
        Args: { _teacher: string }
        Returns: {
          v_end: string
          v_plan: string
          v_start: string
        }[]
      }
      ai_plan_caps: {
        Args: { _plan: string }
        Returns: {
          files: number
          presentations: number
          quizzes: number
        }[]
      }
      ai_quota_state: { Args: { _teacher: string }; Returns: Json }
      attendance_student_enrolled: {
        Args: { _course_id: string; _student_id: string }
        Returns: boolean
      }
      can_read_course_content: {
        Args: { _course_id: string }
        Returns: boolean
      }
      can_see_named_students: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      cancel_account_deletion_request: {
        Args: { _id: string }
        Returns: boolean
      }
      child_report: { Args: { _student_id: string }; Returns: Json }
      choose_my_role: {
        Args: { _role: Database["public"]["Enums"]["app_role"] }
        Returns: undefined
      }
      cleanup_duplicate_drafts: {
        Args: { _apply?: boolean; _course_id: string }
        Returns: Json
      }
      code_attempt_gate: { Args: { _kind: string }; Returns: undefined }
      code_attempt_record: {
        Args: { _kind: string; _success: boolean }
        Returns: undefined
      }
      count_owned_storage_objects: {
        Args: { _user_id: string }
        Returns: number
      }
      course_has_groups: { Args: { _course_id: string }; Returns: boolean }
      course_has_publishable_group: {
        Args: { _course_id: string }
        Returns: boolean
      }
      course_invite_codes: {
        Args: { _course_id: string }
        Returns: {
          code: string
          created_at: string
          expires_at: string
          group_name: string
          id: string
          label: string
          revoked_at: string
          used_at: string
          used_by_name: string
          used_by_phone: string
        }[]
      }
      course_is_published: { Args: { _course_id: string }; Returns: boolean }
      decide_account_deletion_request: {
        Args: { _approve: boolean; _id: string; _version: number }
        Returns: string
      }
      decide_join_request: {
        Args: { _approve: boolean; _course_id: string; _request_id: string }
        Returns: undefined
      }
      delete_rejected_question: {
        Args: { _question_id: string }
        Returns: undefined
      }
      delete_teacher_activity: {
        Args: { _activity_id: string }
        Returns: undefined
      }
      delete_teacher_question: {
        Args: { _question_id: string }
        Returns: undefined
      }
      deletion_allowed: { Args: { _user_id: string }; Returns: boolean }
      deletion_blocker: { Args: { _user_id: string }; Returns: string }
      deletion_job_abort: {
        Args: { _epoch: number; _error: string; _job: string }
        Returns: boolean
      }
      deletion_job_acquire_block: {
        Args: { _epoch: number; _job: string }
        Returns: boolean
      }
      deletion_job_claim: {
        Args: { _job: string; _lease_seconds: number }
        Returns: number
      }
      deletion_job_cleanup_rows: {
        Args: { _epoch: number; _job: string }
        Returns: boolean
      }
      deletion_job_holds_lease: {
        Args: { _epoch: number; _job: string; _phase: string }
        Returns: boolean
      }
      deletion_job_reconcile_gone: {
        Args: { _epoch: number; _job: string }
        Returns: boolean
      }
      deletion_job_save_departed: {
        Args: { _epoch: number; _job: string }
        Returns: boolean
      }
      deletion_job_set_phase: {
        Args: { _epoch: number; _error?: string; _job: string; _phase: string }
        Returns: boolean
      }
      deletion_runnable_jobs: {
        Args: { _limit: number; _only: string[] }
        Returns: string[]
      }
      file_reset_request: { Args: { _phone: string }; Returns: undefined }
      find_message_recipient: {
        Args: { _email: string }
        Returns: {
          email: string
          full_name: string
          id: string
          roles: string[]
        }[]
      }
      get_my_link_code: { Args: { _regenerate?: boolean }; Returns: string }
      get_plan_view: { Args: { _course_id: string }; Returns: Json }
      grant_ai_credits: {
        Args: {
          _note: string
          _source: string
          _teacher_id: string
          _units: number
        }
        Returns: string
      }
      grant_ai_credits_by_email: {
        Args: { _email: string; _note?: string; _units: number }
        Returns: string
      }
      grant_teacher_access: {
        Args: {
          _days: number
          _kind: string
          _plan_id: string
          _reason: string
          _teacher_id: string
        }
        Returns: string
      }
      grant_teacher_subscription: {
        Args: {
          _billing_cycle: string
          _plan_id: string
          _reason: string
          _teacher_id: string
        }
        Returns: string
      }
      group_can_see: {
        Args: { _course_id: string; _item_id: string; _item_type: string }
        Returns: boolean
      }
      has_admin_permission: { Args: { _permission: string }; Returns: boolean }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      invite_code_fresh: { Args: Record<PropertyKey, never>; Returns: string }
      invite_code_new: { Args: Record<PropertyKey, never>; Returns: string }
      is_account_blocked: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_class_teacher: { Args: { _class_id: string }; Returns: boolean }
      is_course_teacher: { Args: { _course_id: string }; Returns: boolean }
      is_deletion_approver: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      is_enrolled: {
        Args: { _course_id: string; _user_id?: string }
        Returns: boolean
      }
      is_org_member: { Args: { _org_id: string }; Returns: boolean }
      is_parent_of: { Args: { _student_id: string }; Returns: boolean }
      is_platform_owner: { Args: Record<PropertyKey, never>; Returns: boolean }
      issue_admin_codes: {
        Args: { _count: number; _note?: string; _permissions: string[] }
        Returns: string[]
      }
      issue_group_codes: {
        Args: {
          _count: number
          _course_id: string
          _group_id: string
          _label?: string
        }
        Returns: string[]
      }
      issue_parent_code: { Args: Record<PropertyKey, never>; Returns: string }
      issue_teacher_codes: {
        Args: {
          _count: number
          _days: number
          _note?: string
          _plan_id: string
        }
        Returns: string[]
      }
      join_course: { Args: { _code: string }; Returns: string }
      list_account_deletion_requests: {
        Args: Record<PropertyKey, never>
        Returns: {
          can_approve: boolean
          email: string
          expires_at: string
          full_name: string
          id: string
          job_error: string
          job_id: string
          job_phase: string
          owner_only: boolean
          requested_at: string
          role: string
          status: string
          user_id: string
          version: number
        }[]
      }
      list_departed_audit_history: {
        Args: Record<PropertyKey, never>
        Returns: {
          counterpart_name: string
          departed_email: string
          departed_name: string
          left_at: string
          relation: string
          row_id: string
          snapshot: Json
          source: string
          user_id: string
        }[]
      }
      list_my_children: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          full_name: string
          linked_at: string
          student_id: string
        }[]
      }
      listing_is_visible: { Args: { _teacher_id: string }; Returns: boolean }
      match_source_chunks: {
        Args: { _count?: number; _course_id: string; _query: string }
        Returns: {
          content: string
          document_id: string
          id: string
          page_number: number
          similarity: number
        }[]
      }
      merge_platform_centers: {
        Args: { _from: string; _to: string }
        Returns: undefined
      }
      my_account_deletion_request: {
        Args: Record<PropertyKey, never>
        Returns: {
          expires_at: string
          id: string
          job_phase: string
          requested_at: string
          status: string
        }[]
      }
      my_admin_invites_pending: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      my_admin_pending: { Args: Record<PropertyKey, never>; Returns: Json }
      my_ai_quota: { Args: Record<PropertyKey, never>; Returns: Json }
      my_group_id: { Args: { _course_id: string }; Returns: string }
      my_parent_codes: {
        Args: Record<PropertyKey, never>
        Returns: {
          code: string
          created_at: string
          expires_at: string
          id: string
          revoked_at: string
          used_at: string
          used_by_name: string
        }[]
      }
      norm_ar: { Args: { _t: string }; Returns: string }
      normalize_center_text: { Args: { _t: string }; Returns: string }
      normalize_title: { Args: { _text: string }; Returns: string }
      owns_teacher_center: { Args: { _id: string }; Returns: boolean }
      parent_sees_course: { Args: { _course_id: string }; Returns: boolean }
      parent_sees_group: { Args: { _group_id: string }; Returns: boolean }
      publish_item_to_groups: {
        Args: {
          _course_id: string
          _group_ids: string[]
          _item_id: string
          _item_type: string
        }
        Returns: number
      }
      redeem_invite_code: {
        Args: { _code: string; _new_user?: string }
        Returns: Json
      }
      redeem_link_code: { Args: { _code: string }; Returns: string }
      refund_ai_usage: { Args: { _event: string }; Returns: undefined }
      refund_ai_usage_ref: {
        Args: { _ref: string; _teacher: string }
        Returns: number
      }
      replace_document_draft: {
        Args: { _document_id: string; _structure: Json }
        Returns: Json
      }
      request_account_deletion: {
        Args: {
          _acknowledged: boolean
          _typed_email: string
          _warning_version: number
        }
        Returns: string
      }
      request_ai_topup: {
        Args: { _note?: string; _units: number }
        Returns: string
      }
      request_teacher_renewal: { Args: { _plan_id: string }; Returns: string }
      request_teacher_subscription: {
        Args: { _billing_cycle: string; _plan_id: string }
        Returns: string
      }
      reserve_ai_usage: {
        Args: { _kind: string; _ref: string; _teacher: string; _units: number }
        Returns: Json
      }
      review_ai_topup: {
        Args: { _approve: boolean; _request_id: string; _review_note?: string }
        Returns: undefined
      }
      review_reset_request: {
        Args: { _approve: boolean; _id: string; _note?: string }
        Returns: undefined
      }
      review_teacher_renewal: {
        Args: {
          _approve: boolean
          _days: number
          _kind: string
          _reason: string
          _request_id: string
        }
        Returns: undefined
      }
      review_teacher_subscription: {
        Args: {
          _approve: boolean
          _days: number
          _kind: string
          _reason: string
          _request_id: string
        }
        Returns: undefined
      }
      revoke_invite_code: { Args: { _id: string }; Returns: undefined }
      search_teachers: {
        Args: {
          _center_id?: string
          _days?: number[]
          _from_hour?: number
          _governorate?: string
          _name?: string
          _only_free?: boolean
          _place?: string
        }
        Returns: Json
      }
      set_admin_permission: {
        Args: { _grant: boolean; _permission: string; _user_id: string }
        Returns: undefined
      }
      set_my_parent_mode: { Args: { _enabled: boolean }; Returns: undefined }
      set_student_group: {
        Args: { _course_id: string; _group_id: string; _student_id: string }
        Returns: undefined
      }
      teacher_access_active: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      teacher_center_visible: {
        Args: { _teacher_id: string }
        Returns: boolean
      }
      teacher_student_counts: {
        Args: { _teacher_ids: string[] }
        Returns: {
          students: number
          teacher_id: string
        }[]
      }
      unpublish_item_from_groups: {
        Args: {
          _course_id: string
          _group_ids: string[]
          _item_id: string
          _item_type: string
        }
        Returns: number
      }
      zeko_bump: { Args: { p_kind: string }; Returns: undefined }
      zeko_provider: { Args: { p_provider: string }; Returns: undefined }
    }
    Enums: {
      app_role: "admin" | "teacher" | "student" | "parent"
      content_status: "draft" | "approved" | "published" | "rejected"
      course_status: "draft" | "published" | "archived"
      doc_category: "curriculum" | "previous_exams" | "other"
      doc_status: "pending" | "uploaded" | "processing" | "processed" | "failed"
      job_status: "queued" | "running" | "succeeded" | "failed"
      link_status: "pending" | "approved" | "rejected"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "teacher", "student", "parent"],
      content_status: ["draft", "approved", "published", "rejected"],
      course_status: ["draft", "published", "archived"],
      doc_category: ["curriculum", "previous_exams", "other"],
      doc_status: ["pending", "uploaded", "processing", "processed", "failed"],
      job_status: ["queued", "running", "succeeded", "failed"],
      link_status: ["pending", "approved", "rejected"],
    },
  },
} as const
