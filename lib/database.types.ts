export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      announcement_dismissals: {
        Row: {
          announcement_id: number
          dismissed_at: string
          facility_id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          announcement_id: number
          dismissed_at?: string
          facility_id?: number
          user_id?: string
        }
        Update: {
          announcement_id?: number
          dismissed_at?: string
          facility_id?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcement_dismissals_announcement_facility_fkey"
            columns: ["announcement_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "announcements"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "announcement_dismissals_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_dismissals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      announcements: {
        Row: {
          audience_type: Database["public"]["Enums"]["announcement_audience"]
          body: string
          created_at: string
          created_by: string | null
          facility_id: number
          group_id: number | null
          id: number
          show_until: string | null
          title: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          audience_type: Database["public"]["Enums"]["announcement_audience"]
          body: string
          created_at?: string
          created_by?: string | null
          facility_id?: number
          group_id?: number | null
          id?: never
          show_until?: string | null
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          audience_type?: Database["public"]["Enums"]["announcement_audience"]
          body?: string
          created_at?: string
          created_by?: string | null
          facility_id?: number
          group_id?: number | null
          id?: never
          show_until?: string | null
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "announcements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcements_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcements_group_facility_fkey"
            columns: ["group_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "announcements_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      app_settings: {
        Row: {
          facility_id: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          facility_id: number
          updated_at?: string
        }
        Update: {
          facility_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_settings_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: true
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_settings: {
        Row: {
          facility_id: number
          green_from: number
          updated_at: string
          yellow_from: number
        }
        ComputedFields: never
        Insert: {
          facility_id: number
          green_from?: number
          updated_at?: string
          yellow_from?: number
        }
        Update: {
          facility_id?: number
          green_from?: number
          updated_at?: string
          yellow_from?: number
        }
        Relationships: [
          {
            foreignKeyName: "attendance_settings_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: true
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
        ]
      }
      cycles: {
        Row: {
          created_at: string
          created_by: string | null
          facility_id: number
          first_day: string
          id: number
          last_day: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          first_day: string
          id?: never
          last_day: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          first_day?: string
          id?: never
          last_day?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cycles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cycles_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cycles_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      duty_areas: {
        Row: {
          created_at: string
          created_by: string | null
          facility_id: number
          id: number
          is_default: boolean
          name: string
          position: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          id?: never
          is_default?: boolean
          name: string
          position?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          id?: never
          is_default?: boolean
          name?: string
          position?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "duty_areas_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "duty_areas_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "duty_areas_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      duty_assignments: {
        Row: {
          created_at: string
          created_by: string | null
          duty_plan_id: number
          duty_type_id: number
          facility_id: number
          id: number
          student_id: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          duty_plan_id: number
          duty_type_id: number
          facility_id?: number
          id?: never
          student_id: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          duty_plan_id?: number
          duty_type_id?: number
          facility_id?: number
          id?: never
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "duty_assignments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "duty_assignments_duty_plan_facility_fkey"
            columns: ["duty_plan_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "duty_plans"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "duty_assignments_duty_type_facility_fkey"
            columns: ["duty_type_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "duty_types"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "duty_assignments_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "duty_assignments_student_facility_fkey"
            columns: ["student_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "facility_id"]
          },
        ]
      }
      duty_plans: {
        Row: {
          created_at: string
          created_by: string | null
          facility_id: number
          id: number
          public_id: string
          published_at: string | null
          published_by: string | null
          status: Database["public"]["Enums"]["duty_plan_status"]
          title: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          id?: never
          public_id: string
          published_at?: string | null
          published_by?: string | null
          status?: Database["public"]["Enums"]["duty_plan_status"]
          title?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          id?: never
          public_id?: string
          published_at?: string | null
          published_by?: string | null
          status?: Database["public"]["Enums"]["duty_plan_status"]
          title?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "duty_plans_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "duty_plans_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "duty_plans_published_by_fkey"
            columns: ["published_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "duty_plans_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      duty_types: {
        Row: {
          area_id: number | null
          code: string
          created_at: string
          created_by: string | null
          description: string | null
          facility_id: number
          id: number
          kind: string
          name: string
          position: number
          retired_at: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          area_id?: number | null
          code: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          facility_id?: number
          id?: never
          kind?: string
          name: string
          position?: number
          retired_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          area_id?: number | null
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          facility_id?: number
          id?: never
          kind?: string
          name?: string
          position?: number
          retired_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "duty_types_area_facility_fkey"
            columns: ["area_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "duty_areas"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "duty_types_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "duty_types_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "duty_types_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      facilities: {
        Row: {
          created_at: string
          id: number
          is_active: boolean
          join_code: string
          name: string
          public_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          is_active?: boolean
          join_code: string
          name: string
          public_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: never
          is_active?: boolean
          join_code?: string
          name?: string
          public_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      facility_join_attempts: {
        Row: {
          attempted_at: string
          id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          id?: never
          user_id: string
        }
        Update: {
          attempted_at?: string
          id?: never
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "facility_join_attempts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_members: {
        Row: {
          created_at: string
          facility_id: number
          group_id: number
          group_kind: Database["public"]["Enums"]["group_kind"]
          student_id: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          facility_id?: number
          group_id: number
          group_kind: Database["public"]["Enums"]["group_kind"]
          student_id: number
        }
        Update: {
          created_at?: string
          facility_id?: number
          group_id?: number
          group_kind?: Database["public"]["Enums"]["group_kind"]
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "group_members_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_members_group_kind_fkey"
            columns: ["group_id", "group_kind", "facility_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id", "kind", "facility_id"]
          },
          {
            foreignKeyName: "group_members_student_id_fkey"
            columns: ["student_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "facility_id"]
          },
        ]
      }
      group_plan_archive_entries: {
        Row: {
          archive_id: number
          end_time: string
          facility_id: number
          id: number
          location_id: number
          start_time: string
          title: string | null
          weekday: number
        }
        ComputedFields: never
        Insert: {
          archive_id: number
          end_time: string
          facility_id?: number
          id?: never
          location_id: number
          start_time: string
          title?: string | null
          weekday: number
        }
        Update: {
          archive_id?: number
          end_time?: string
          facility_id?: number
          id?: never
          location_id?: number
          start_time?: string
          title?: string | null
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "group_plan_archive_entries_archive_facility_fkey"
            columns: ["archive_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "group_plan_archives"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "group_plan_archive_entries_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_plan_archive_entries_location_facility_fkey"
            columns: ["location_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id", "facility_id"]
          },
        ]
      }
      group_plan_archives: {
        Row: {
          archived_at: string
          created_by: string | null
          facility_id: number
          group_id: number
          id: number
          name: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string
          created_by?: string | null
          facility_id?: number
          group_id: number
          id?: never
          name?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          archived_at?: string
          created_by?: string | null
          facility_id?: number
          group_id?: number
          id?: never
          name?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "group_plan_archives_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_plan_archives_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_plan_archives_group_facility_fkey"
            columns: ["group_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "group_plan_archives_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_schedule_entries: {
        Row: {
          created_at: string
          created_by: string | null
          end_time: string
          facility_id: number
          group_id: number
          id: number
          location_id: number
          start_time: string
          title: string | null
          updated_at: string
          updated_by: string | null
          weekday: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          end_time: string
          facility_id?: number
          group_id: number
          id?: never
          location_id: number
          start_time: string
          title?: string | null
          updated_at?: string
          updated_by?: string | null
          weekday: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          end_time?: string
          facility_id?: number
          group_id?: number
          id?: never
          location_id?: number
          start_time?: string
          title?: string | null
          updated_at?: string
          updated_by?: string | null
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "group_schedule_entries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_schedule_entries_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_schedule_entries_group_facility_fkey"
            columns: ["group_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "group_schedule_entries_location_facility_fkey"
            columns: ["location_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "group_schedule_entries_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      groups: {
        Row: {
          color: string | null
          created_at: string
          description: string | null
          facility_id: number
          id: number
          kind: Database["public"]["Enums"]["group_kind"]
          name: string
          public_id: string
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          created_at?: string
          description?: string | null
          facility_id?: number
          id?: never
          kind?: Database["public"]["Enums"]["group_kind"]
          name: string
          public_id: string
        }
        Update: {
          color?: string | null
          created_at?: string
          description?: string | null
          facility_id?: number
          id?: never
          kind?: Database["public"]["Enums"]["group_kind"]
          name?: string
          public_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "groups_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
        ]
      }
      holiday_periods: {
        Row: {
          created_at: string
          created_by: string | null
          facility_id: number
          first_day: string
          id: number
          last_day: string
          name: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          first_day: string
          id?: never
          last_day: string
          name?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          first_day?: string
          id?: never
          last_day?: string
          name?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "holiday_periods_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "holiday_periods_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "holiday_periods_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      locations: {
        Row: {
          color: string | null
          created_at: string
          facility_id: number
          id: number
          name: string
          role: Database["public"]["Enums"]["location_role"] | null
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          created_at?: string
          facility_id?: number
          id?: never
          name: string
          role?: Database["public"]["Enums"]["location_role"] | null
        }
        Update: {
          color?: string | null
          created_at?: string
          facility_id?: number
          id?: never
          name?: string
          role?: Database["public"]["Enums"]["location_role"] | null
        }
        Relationships: [
          {
            foreignKeyName: "locations_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
        ]
      }
      module_access: {
        Row: {
          facility_id: number
          module_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          facility_id: number
          module_id: string
          user_id: string
        }
        Update: {
          facility_id?: number
          module_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "module_access_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "module_access_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          kind: string
          module: string
          push_enabled: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          kind: string
          module: string
          push_enabled: boolean
          user_id: string
        }
        Update: {
          kind?: string
          module?: string
          push_enabled?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          created_at: string
          facility_id: number
          id: number
          kind: string
          link: string
          module: string
          params: NonNullable<Json>
          read_at: string | null
          settle_key: string | null
          settled_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          facility_id?: number
          id?: never
          kind: string
          link: string
          module: string
          params?: NonNullable<Json>
          read_at?: string | null
          settle_key?: string | null
          settled_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          facility_id?: number
          id?: never
          kind?: string
          link?: string
          module?: string
          params?: NonNullable<Json>
          read_at?: string | null
          settle_key?: string | null
          settled_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          facility_id: number | null
          full_name: string
          id: string
          onboarded_at: string | null
          role: Database["public"]["Enums"]["app_role"]
          roll_call_taker: boolean
          student_id: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string
          facility_id?: number | null
          full_name?: string
          id: string
          onboarded_at?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          roll_call_taker?: boolean
          student_id?: number | null
        }
        Update: {
          created_at?: string
          email?: string
          facility_id?: number | null
          full_name?: string
          id?: string
          onboarded_at?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          roll_call_taker?: boolean
          student_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: true
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: number
          locale: string
          p256dh: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: never
          locale: string
          p256dh: string
          updated_at?: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: never
          locale?: string
          p256dh?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      roll_call_mark_locations: {
        Row: {
          created_at: string
          created_by: string | null
          facility_id: number
          id: number
          location_id: number
          mark_id: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          id?: never
          location_id: number
          mark_id: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          id?: never
          location_id?: number
          mark_id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "roll_call_mark_locations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_call_mark_locations_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_call_mark_locations_location_facility_fkey"
            columns: ["location_id", "facility_id"]
            isOneToOne: true
            referencedRelation: "locations"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "roll_call_mark_locations_mark_facility_fkey"
            columns: ["mark_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "roll_call_marks"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "roll_call_mark_locations_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      roll_call_marks: {
        Row: {
          code: string
          color: string
          created_at: string
          created_by: string | null
          facility_id: number
          id: number
          key: string | null
          name: string
          on_tap: boolean
          position: number
          retired_at: string | null
          updated_at: string
          updated_by: string | null
          weight: number | null
        }
        ComputedFields: never
        Insert: {
          code: string
          color?: string
          created_at?: string
          created_by?: string | null
          facility_id?: number
          id?: never
          key?: string | null
          name: string
          on_tap?: boolean
          position?: number
          retired_at?: string | null
          updated_at?: string
          updated_by?: string | null
          weight?: number | null
        }
        Update: {
          code?: string
          color?: string
          created_at?: string
          created_by?: string | null
          facility_id?: number
          id?: never
          key?: string | null
          name?: string
          on_tap?: boolean
          position?: number
          retired_at?: string | null
          updated_at?: string
          updated_by?: string | null
          weight?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "roll_call_marks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_call_marks_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_call_marks_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      roll_call_students: {
        Row: {
          block_detail: string | null
          block_label: string | null
          block_location_color: string | null
          block_location_id: number | null
          block_location_name: string | null
          block_source: string | null
          facility_id: number
          id: number
          mark_id: number | null
          mark_prefilled: boolean
          marked_at: string | null
          marked_by: string | null
          note: string | null
          roll_call_id: number
          student_id: number
        }
        ComputedFields: never
        Insert: {
          block_detail?: string | null
          block_label?: string | null
          block_location_color?: string | null
          block_location_id?: number | null
          block_location_name?: string | null
          block_source?: string | null
          facility_id?: number
          id?: never
          mark_id?: number | null
          mark_prefilled?: boolean
          marked_at?: string | null
          marked_by?: string | null
          note?: string | null
          roll_call_id: number
          student_id: number
        }
        Update: {
          block_detail?: string | null
          block_label?: string | null
          block_location_color?: string | null
          block_location_id?: number | null
          block_location_name?: string | null
          block_source?: string | null
          facility_id?: number
          id?: never
          mark_id?: number | null
          mark_prefilled?: boolean
          marked_at?: string | null
          marked_by?: string | null
          note?: string | null
          roll_call_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "roll_call_students_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_call_students_mark_facility_fkey"
            columns: ["mark_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "roll_call_marks"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "roll_call_students_marked_by_fkey"
            columns: ["marked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_call_students_roll_call_facility_fkey"
            columns: ["roll_call_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "roll_call_summaries"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "roll_call_students_roll_call_facility_fkey"
            columns: ["roll_call_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "roll_calls"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "roll_call_students_student_facility_fkey"
            columns: ["student_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "facility_id"]
          },
        ]
      }
      roll_call_titles: {
        Row: {
          created_at: string
          created_by: string | null
          facility_id: number
          id: number
          name: string
          position: number
          retired_at: string | null
          updated_at: string
          updated_by: string | null
          usual_time: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          id?: never
          name: string
          position?: number
          retired_at?: string | null
          updated_at?: string
          updated_by?: string | null
          usual_time?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          id?: never
          name?: string
          position?: number
          retired_at?: string | null
          updated_at?: string
          updated_by?: string | null
          usual_time?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "roll_call_titles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_call_titles_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_call_titles_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      roll_call_working_on: {
        Row: {
          facility_id: number
          last_seen_at: string
          roll_call_id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          facility_id: number
          last_seen_at?: string
          roll_call_id: number
          user_id: string
        }
        Update: {
          facility_id?: number
          last_seen_at?: string
          roll_call_id?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "roll_call_working_on_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_call_working_on_roll_call_id_facility_id_fkey"
            columns: ["roll_call_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "roll_call_summaries"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "roll_call_working_on_roll_call_id_facility_id_fkey"
            columns: ["roll_call_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "roll_calls"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "roll_call_working_on_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      roll_calls: {
        Row: {
          created_at: string
          created_by: string | null
          facility_id: number
          id: number
          public_id: string
          saved_at: string | null
          saved_by: string | null
          scope_kind: string
          scope_label: string | null
          started_at: string
          started_by: string | null
          status: string
          title_id: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          id?: never
          public_id: string
          saved_at?: string | null
          saved_by?: string | null
          scope_kind?: string
          scope_label?: string | null
          started_at?: string
          started_by?: string | null
          status?: string
          title_id?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          facility_id?: number
          id?: never
          public_id?: string
          saved_at?: string | null
          saved_by?: string | null
          scope_kind?: string
          scope_label?: string | null
          started_at?: string
          started_by?: string | null
          status?: string
          title_id?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "roll_calls_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_calls_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_calls_saved_by_fkey"
            columns: ["saved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_calls_started_by_fkey"
            columns: ["started_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_calls_title_facility_fkey"
            columns: ["title_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "roll_call_titles"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "roll_calls_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduled_notifications: {
        Row: {
          audience_entity_id: number | null
          audience_type: Database["public"]["Enums"]["notification_audience"]
          audience_user_id: string | null
          cancel_key: string | null
          created_at: string
          delivered_at: string | null
          exclude_user_id: string | null
          facility_id: number
          id: number
          kind: string
          link: string
          module: string
          params: NonNullable<Json>
          send_at: string
          settle_key: string | null
          status: Database["public"]["Enums"]["scheduled_notification_status"]
        }
        ComputedFields: never
        Insert: {
          audience_entity_id?: number | null
          audience_type: Database["public"]["Enums"]["notification_audience"]
          audience_user_id?: string | null
          cancel_key?: string | null
          created_at?: string
          delivered_at?: string | null
          exclude_user_id?: string | null
          facility_id?: number
          id?: never
          kind: string
          link: string
          module: string
          params?: NonNullable<Json>
          send_at: string
          settle_key?: string | null
          status?: Database["public"]["Enums"]["scheduled_notification_status"]
        }
        Update: {
          audience_entity_id?: number | null
          audience_type?: Database["public"]["Enums"]["notification_audience"]
          audience_user_id?: string | null
          cancel_key?: string | null
          created_at?: string
          delivered_at?: string | null
          exclude_user_id?: string | null
          facility_id?: number
          id?: never
          kind?: string
          link?: string
          module?: string
          params?: NonNullable<Json>
          send_at?: string
          settle_key?: string | null
          status?: Database["public"]["Enums"]["scheduled_notification_status"]
        }
        Relationships: [
          {
            foreignKeyName: "scheduled_notifications_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
        ]
      }
      schedules_settings: {
        Row: {
          facility_id: number
          holiday_mode: boolean
          uni_plans_expected_from: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          facility_id: number
          holiday_mode?: boolean
          uni_plans_expected_from?: string | null
          updated_at?: string
        }
        Update: {
          facility_id?: number
          holiday_mode?: boolean
          uni_plans_expected_from?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedules_settings_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: true
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
        ]
      }
      student_exceptions: {
        Row: {
          created_at: string
          created_by: string | null
          ends_at: string
          facility_id: number
          id: number
          location_id: number
          note: string | null
          starts_at: string
          student_id: number
          title: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          ends_at: string
          facility_id?: number
          id?: never
          location_id: number
          note?: string | null
          starts_at: string
          student_id: number
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          ends_at?: string
          facility_id?: number
          id?: never
          location_id?: number
          note?: string | null
          starts_at?: string
          student_id?: number
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_exceptions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_exceptions_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_exceptions_location_facility_fkey"
            columns: ["location_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "student_exceptions_student_facility_fkey"
            columns: ["student_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "student_exceptions_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      student_schedule_entries: {
        Row: {
          created_at: string
          created_by: string | null
          end_time: string
          facility_id: number
          id: number
          start_time: string
          student_id: number
          title: string | null
          updated_at: string
          updated_by: string | null
          weekday: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          end_time: string
          facility_id?: number
          id?: never
          start_time: string
          student_id: number
          title?: string | null
          updated_at?: string
          updated_by?: string | null
          weekday: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          end_time?: string
          facility_id?: number
          id?: never
          start_time?: string
          student_id?: number
          title?: string | null
          updated_at?: string
          updated_by?: string | null
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "student_schedule_entries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_schedule_entries_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_schedule_entries_student_facility_fkey"
            columns: ["student_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "student_schedule_entries_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      student_uni_plan_changes: {
        Row: {
          changed_at: string
          facility_id: number
          student_id: number
        }
        ComputedFields: never
        Insert: {
          changed_at: string
          facility_id?: number
          student_id: number
        }
        Update: {
          changed_at?: string
          facility_id?: number
          student_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "student_uni_plan_changes_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_uni_plan_changes_student_facility_fkey"
            columns: ["student_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "facility_id"]
          },
        ]
      }
      students: {
        Row: {
          created_at: string
          facility_id: number
          first_name: string
          id: number
          is_active: boolean
          last_name: string
          notes: string | null
          outside_paused: boolean
          public_id: string
          travel_minutes: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          facility_id?: number
          first_name: string
          id?: never
          is_active?: boolean
          last_name: string
          notes?: string | null
          outside_paused?: boolean
          public_id: string
          travel_minutes?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          facility_id?: number
          first_name?: string
          id?: never
          is_active?: boolean
          last_name?: string
          notes?: string | null
          outside_paused?: boolean
          public_id?: string
          travel_minutes?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "students_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
        ]
      }
      uni_plan_submission_entries: {
        Row: {
          end_time: string
          facility_id: number
          id: number
          start_time: string
          submission_id: number
          title: string | null
          weekday: number
        }
        ComputedFields: never
        Insert: {
          end_time: string
          facility_id?: number
          id?: never
          start_time: string
          submission_id: number
          title?: string | null
          weekday: number
        }
        Update: {
          end_time?: string
          facility_id?: number
          id?: never
          start_time?: string
          submission_id?: number
          title?: string | null
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "uni_plan_submission_entries_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "uni_plan_submission_entries_submission_facility_fkey"
            columns: ["submission_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "uni_plan_submissions"
            referencedColumns: ["id", "facility_id"]
          },
        ]
      }
      uni_plan_submissions: {
        Row: {
          facility_id: number
          id: number
          public_id: string
          reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["uni_plan_submission_status"]
          student_id: number
          submitted_at: string
          submitted_by: string | null
          withdrawn_at: string | null
        }
        ComputedFields: never
        Insert: {
          facility_id?: number
          id?: never
          public_id: string
          reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["uni_plan_submission_status"]
          student_id: number
          submitted_at?: string
          submitted_by?: string | null
          withdrawn_at?: string | null
        }
        Update: {
          facility_id?: number
          id?: never
          public_id?: string
          reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["uni_plan_submission_status"]
          student_id?: number
          submitted_at?: string
          submitted_by?: string | null
          withdrawn_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "uni_plan_submissions_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "uni_plan_submissions_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "uni_plan_submissions_student_facility_fkey"
            columns: ["student_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "facility_id"]
          },
          {
            foreignKeyName: "uni_plan_submissions_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      roll_call_summaries: {
        Row: {
          counts: Json | null
          facility_id: number
          id: number
          public_id: string
          saved_at: string | null
          scope_kind: string
          scope_label: string | null
          started_at: string
          started_by: string | null
          started_by_name: string | null
          status: string
          title: string | null
          title_id: number | null
          total: number | null
          unmarked: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "roll_calls_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_calls_started_by_fkey"
            columns: ["started_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roll_calls_title_facility_fkey"
            columns: ["title_id", "facility_id"]
            isOneToOne: false
            referencedRelation: "roll_call_titles"
            referencedColumns: ["id", "facility_id"]
          },
        ]
      }
    }
    Functions: {
      activate_group_plan_archive: {
        Args: {
          p_archive: number
          p_outgoing_name?: string
          p_replace_active?: boolean
        }
        Returns: Json
      }
      add_duty_fair_assignment: {
        Args: {
          p_draft_id: number
          p_duty_type_id: number
          p_student_id: number
        }
        Returns: undefined
      }
      announcement_author_names: {
        Args: { p_announcement_ids: number[] }
        Returns: {
          full_name: string
          user_id: string
        }[]
      }
      archive_group_plan: {
        Args: { p_group: number; p_name?: string }
        Returns: number
      }
      attendance_copy_facility_settings: {
        Args: {
          p_location_map: Json
          p_source_facility_id: number
          p_target_facility_id: number
        }
        Returns: undefined
      }
      attendance_rename_seeded_marks: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      attendance_seed_facility: {
        Args: { p_facility_id: number }
        Returns: undefined
      }
      batch_update_roll_call_marks: {
        Args: { p_edits: Json }
        Returns: {
          roll_call_id: number
          student_id: number
        }[]
      }
      board_at: {
        Args: { p_at?: string }
        Returns: {
          ends_at: string
          group_id: number
          location_id: number
          source: string
          starts_at: string
          student_id: number
          title: string
        }[]
      }
      board_at_for_facility: {
        Args: { p_at?: string; p_facility_id: number }
        Returns: {
          ends_at: string
          group_id: number
          location_id: number
          source: string
          starts_at: string
          student_id: number
          title: string
        }[]
      }
      board_next: {
        Args: { p_at?: string }
        Returns: {
          change_at: string
          ends_at: string
          group_id: number
          location_id: number
          source: string
          starts_at: string
          student_id: number
          title: string
        }[]
      }
      board_week: {
        Args: { p_at?: string }
        Returns: {
          ends_at: string
          group_id: number
          location_id: number
          source: string
          starts_at: string
          student_id: number
          title: string
        }[]
      }
      can_read_roll_call: { Args: { p_roll_call_id: number }; Returns: boolean }
      can_take_roll_calls: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      can_use_roll_call: { Args: { p_roll_call_id: number }; Returns: boolean }
      cancel_scheduled_notification: {
        Args: {
          p_cancel_key?: string
          p_facility_id?: number
          p_id?: number
          p_module?: string
        }
        Returns: number
      }
      claim_due_scheduled_notifications: {
        Args: { p_limit?: number }
        Returns: {
          created_at: string
          facility_id: number
          id: number
          kind: string
          link: string
          module: string
          params: NonNullable<Json>
          read_at: string | null
          settle_key: string | null
          settled_at: string | null
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "notifications"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      confirm_uni_plan_submission: {
        Args: { p_id: number }
        Returns: undefined
      }
      copy_roll_call: {
        Args: { p_roll_call_id: number; p_students: Json; p_title_id?: number }
        Returns: number
      }
      create_duty_plan_draft: {
        Args: { p_copy_from_plan_id?: number; p_title?: string }
        Returns: number
      }
      create_facility: {
        Args: { p_name: string; p_source_facility_id?: number }
        Returns: {
          created_at: string
          id: number
          is_active: boolean
          join_code: string
          name: string
          public_id: string
        }[]
      }
      current_facility_id: { Args: Record<PropertyKey, never>; Returns: number }
      current_student_id: { Args: Record<PropertyKey, never>; Returns: number }
      delete_archived_duty_plan: {
        Args: { p_expected_updated_at: string; p_plan_id: number }
        Returns: undefined
      }
      delete_duty_area: { Args: { p_id: number }; Returns: number }
      delete_planned_round: {
        Args: { p_expected_updated_at: string; p_plan_id: number }
        Returns: undefined
      }
      dispatch_scheduled_notifications: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      duties_copy_facility_settings: {
        Args: { p_source_facility_id: number; p_target_facility_id: number }
        Returns: undefined
      }
      duties_privileged_op: {
        Args: { p_op: string; p_relid: unknown }
        Returns: boolean
      }
      duties_seed_facility: {
        Args: { p_facility_id: number }
        Returns: undefined
      }
      duty_changes_for_active_students: {
        Args: { p_changes: Json }
        Returns: Json
      }
      duty_plan_overview: {
        Args: Record<PropertyKey, never>
        Returns: {
          area_id: number
          area_name: string
          assignees: Json
          duty_description: string
          duty_name: string
          duty_type_id: number
          kind: string
          plan_id: number
          plan_title: string
          published_at: string
        }[]
      }
      duty_plan_student_changes: {
        Args: { p_after: Json; p_before: Json }
        Returns: Json
      }
      duty_plan_student_sets: { Args: { p_plan_id: number }; Returns: Json }
      duty_type_backfill_code: {
        Args: { p_name: string; p_taken?: string[] }
        Returns: string
      }
      edit_published_duty_plan: {
        Args: {
          p_assignments: Json
          p_expected_updated_at: string
          p_plan_id: number
          p_published_at: string
          p_title: string
        }
        Returns: Json
      }
      finish_onboarding: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      generate_facility_join_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      generate_public_id: { Args: Record<PropertyKey, never>; Returns: string }
      get_facility_code: { Args: Record<PropertyKey, never>; Returns: string }
      guest_reads_notification: {
        Args: { p_link: string; p_module: string; p_user_id: string }
        Returns: boolean
      }
      has_any_module_access: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      has_module_access: { Args: { p_module: string }; Returns: boolean }
      holiday_at: {
        Args: { p_at?: string }
        Returns: {
          first_day: string
          last_day: string
          manual: boolean
          period_id: number
          period_name: string
        }[]
      }
      is_facility_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_roll_call_taker: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_system_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      join_facility_by_code: {
        Args: { p_code: string }
        Returns: {
          facility_id: number
          facility_name: string
          joined: boolean
        }[]
      }
      leave_facility: { Args: Record<PropertyKey, never>; Returns: undefined }
      location_in_facility: {
        Args: { p_facility_id: number; p_location_id: number }
        Returns: boolean
      }
      lock_duty_plan_round_order: {
        Args: { p_facility_id: number }
        Returns: undefined
      }
      lock_planned_round_for_staff: {
        Args: { p_expected_updated_at: string; p_plan_id: number }
        Returns: {
          created_at: string
          created_by: string | null
          facility_id: number
          id: number
          public_id: string
          published_at: string | null
          published_by: string | null
          status: Database["public"]["Enums"]["duty_plan_status"]
          title: string | null
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "duty_plans"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      move_duty_area: {
        Args: { p_id: number; p_up: boolean }
        Returns: boolean
      }
      move_duty_type: {
        Args: { p_id: number; p_up: boolean }
        Returns: boolean
      }
      move_roll_call_mark: {
        Args: { p_id: number; p_up: boolean }
        Returns: boolean
      }
      move_roll_call_title: {
        Args: { p_id: number; p_up: boolean }
        Returns: boolean
      }
      my_attendance: {
        Args: { p_from?: string }
        Returns: {
          mark_code: string
          mark_color: string
          mark_id: number
          mark_key: string
          mark_name: string
          roll_call_id: number
          started_at: string
          title: string
          weight: number
        }[]
      }
      my_duties: {
        Args: Record<PropertyKey, never>
        Returns: {
          duty_name: string
          duty_type_id: number
          kind: string
        }[]
      }
      my_rate_levels: {
        Args: Record<PropertyKey, never>
        Returns: {
          green_from: number
          yellow_from: number
        }[]
      }
      publish_due_planned_rounds: { Args: { p_now?: string }; Returns: number }
      publish_duty_plan_draft: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      publish_planned_round_now: {
        Args: { p_expected_updated_at: string; p_plan_id: number }
        Returns: Json
      }
      purge_old_notifications: {
        Args: { p_older_than?: string }
        Returns: number
      }
      record_duty_plan_past_round: {
        Args: { p_assignments: Json; p_published_at: string; p_title: string }
        Returns: number
      }
      record_roll_call_working_on: {
        Args: { p_roll_call_id: number }
        Returns: undefined
      }
      regenerate_facility_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      reject_uni_plan_submission: {
        Args: { p_id: number; p_reason?: string }
        Returns: undefined
      }
      remove_pending_user_from_facility: {
        Args: { p_id: string }
        Returns: undefined
      }
      resolve_notification_audience: {
        Args: {
          p_audience: Database["public"]["Enums"]["notification_audience"]
          p_entity_id?: number
          p_exclude_user_id?: string
          p_facility_id?: number
          p_link?: string
          p_module?: string
          p_user_id?: string
        }
        Returns: {
          user_id: string
        }[]
      }
      resolve_notification_facility_id: {
        Args: {
          p_audience: Database["public"]["Enums"]["notification_audience"]
          p_entity_id?: number
          p_exclude_user_id?: string
          p_facility_id?: number
          p_user_id?: string
        }
        Returns: number
      }
      retire_duty_type: {
        Args: { p_id: number; p_retired: boolean }
        Returns: Json
      }
      rewrite_entity_notification_links: {
        Args: { p_prefix: string; p_table: unknown }
        Returns: undefined
      }
      roll_call_blocks: {
        Args: { p_roll_call_id?: number; p_student_id?: number }
        Returns: {
          block_detail: string
          block_label: string
          block_location_color: string
          block_location_name: string
          block_source: string
          roll_call_id: number
          student_id: number
        }[]
      }
      roll_call_candidates: {
        Args: Record<PropertyKey, never>
        Returns: {
          first_name: string
          group_id: number
          id: number
          last_name: string
        }[]
      }
      roll_call_groups: {
        Args: Record<PropertyKey, never>
        Returns: {
          color: string
          id: number
          kind: string
          member_ids: number[]
          name: string
        }[]
      }
      roll_call_lists_used: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: number
          list: string
        }[]
      }
      roll_call_mark_weights: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: number
          weight: number
        }[]
      }
      roll_call_new_rows: {
        Args: { p_scope_kind: string; p_students: Json }
        Returns: Json
      }
      roll_call_prefill_mark: {
        Args: {
          p_block_source: string
          p_facility_id?: number
          p_location_id: number
        }
        Returns: number
      }
      roll_call_roster: {
        Args: { p_roll_call_id: number }
        Returns: {
          first_name: string
          group_id: number
          is_active: boolean
          last_name: string
          student_id: number
        }[]
      }
      roll_call_starter_name: {
        Args: { p_roll_call_id: number }
        Returns: string
      }
      roll_call_titles_used_today: {
        Args: { p_except?: number }
        Returns: number[]
      }
      roll_calls_used_today: {
        Args: { p_except?: number }
        Returns: {
          can_open: boolean
          public_id: string
          started_at: string
          started_by_name: string
          status: string
          title_id: number
        }[]
      }
      roll_calls_working_on: {
        Args: { p_roll_call_ids: number[] }
        Returns: {
          full_name: string
          roll_call_id: number
          user_id: string
        }[]
      }
      save_roll_call: { Args: { p_roll_call_id: number }; Returns: boolean }
      saved_mark_counts: {
        Args: { p_from: string; p_until: string }
        Returns: {
          cells: number
          mark_id: number
          roll_call_id: number
          started_at: string
        }[]
      }
      schedule_duty_plan_draft: {
        Args: { p_publish_at: string }
        Returns: number
      }
      schedule_notification: {
        Args: {
          p_audience: Database["public"]["Enums"]["notification_audience"]
          p_audience_entity_id?: number
          p_audience_user_id?: string
          p_cancel_key?: string
          p_exclude_user_id?: string
          p_facility_id?: number
          p_kind: string
          p_link?: string
          p_module: string
          p_params?: Json
          p_send_at: string
          p_settle_key?: string
        }
        Returns: {
          audience_entity_id: number | null
          audience_type: Database["public"]["Enums"]["notification_audience"]
          audience_user_id: string | null
          cancel_key: string | null
          created_at: string
          delivered_at: string | null
          exclude_user_id: string | null
          facility_id: number
          id: number
          kind: string
          link: string
          module: string
          params: NonNullable<Json>
          send_at: string
          settle_key: string | null
          status: Database["public"]["Enums"]["scheduled_notification_status"]
        }
        SetofOptions: {
          from: "*"
          to: "scheduled_notifications"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      schedules_copy_facility_settings: {
        Args: { p_source_facility_id: number; p_target_facility_id: number }
        Returns: Json
      }
      schedules_seed_facility: {
        Args: { p_facility_id: number }
        Returns: undefined
      }
      send_notifications: {
        Args: {
          p_audience: Database["public"]["Enums"]["notification_audience"]
          p_audience_entity_id?: number
          p_audience_user_id?: string
          p_exclude_user_id?: string
          p_facility_id?: number
          p_kind: string
          p_link?: string
          p_module: string
          p_params?: Json
          p_settle_key?: string
        }
        Returns: {
          created_at: string
          facility_id: number
          id: number
          kind: string
          link: string
          module: string
          params: NonNullable<Json>
          read_at: string | null
          settle_key: string | null
          settled_at: string | null
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "notifications"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      set_draft_student_duties: {
        Args: {
          p_draft_id: number
          p_duty_type_ids: number[]
          p_student_id: number
        }
        Returns: undefined
      }
      set_guest_modules: {
        Args: { p_modules: string[]; p_restore?: boolean; p_user_id: string }
        Returns: undefined
      }
      set_guest_name: {
        Args: { p_name: string; p_user_id: string }
        Returns: undefined
      }
      set_roll_call_date: {
        Args: { p_roll_call_id: number; p_started_at: string }
        Returns: boolean
      }
      set_roll_call_mark_locations: {
        Args: { p_location_ids: number[]; p_mark_id: number }
        Returns: undefined
      }
      set_roll_call_students: {
        Args: {
          p_roll_call_id: number
          p_scope_kind: string
          p_scope_label: string
          p_students: Json
        }
        Returns: number[]
      }
      set_student_clubs: {
        Args: { p_clubs: number[]; p_student: number }
        Returns: boolean
      }
      set_student_group: {
        Args: { p_group: number; p_students: number[] }
        Returns: number
      }
      settle_expired_announcement_notifications: {
        Args: { p_at?: string }
        Returns: number
      }
      settle_notifications: {
        Args: { p_facility_id?: number; p_module: string; p_settle_key: string }
        Returns: number
      }
      start_roll_call: {
        Args: {
          p_scope_kind: string
          p_scope_label: string
          p_students: Json
          p_title_id: number
          p_title_suggested?: boolean
        }
        Returns: number
      }
      store_roll_call_blocks: {
        Args: { p_roll_call_id: number; p_students: Json }
        Returns: undefined
      }
      student_group_id: { Args: { p_student_id: number }; Returns: number }
      student_is_active: { Args: { p_student_id: number }; Returns: boolean }
      student_notes: { Args: { p_student: number }; Returns: string }
      submit_uni_plan: { Args: { p_entries: Json }; Returns: number }
      system_delete_unassigned_pending_user: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      system_get_facility: {
        Args: { p_public_id: string }
        Returns: {
          created_at: string
          id: number
          is_active: boolean
          join_code: string
          name: string
          public_id: string
        }[]
      }
      system_list_admins_and_unassigned: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          full_name: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
        }[]
      }
      system_list_facilities: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          id: number
          is_active: boolean
          join_code: string
          name: string
          public_id: string
        }[]
      }
      system_list_facility_users: {
        Args: { p_facility_id: number }
        Returns: {
          email: string
          full_name: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
        }[]
      }
      system_regenerate_facility_code: {
        Args: { p_id: number }
        Returns: string
      }
      system_rename_facility: {
        Args: { p_id: number; p_name: string }
        Returns: undefined
      }
      system_set_facility_active: {
        Args: { p_id: number; p_is_active: boolean }
        Returns: undefined
      }
      system_set_facility_user_role: {
        Args: { p_action: string; p_facility_id: number; p_user_id: string }
        Returns: undefined
      }
      system_set_system_admin_role: {
        Args: { p_promote: boolean; p_user_id: string }
        Returns: undefined
      }
      taker_may_use_roll_call: {
        Args: { p_scope_kind: string; p_started_at: string }
        Returns: boolean
      }
      travel_windows: {
        Args: Record<PropertyKey, never>
        Returns: {
          from_uni_until: string
          student_id: number
          to_uni_from: string
          uni_day_from: string
          uni_day_until: string
          weekday: number
        }[]
      }
      undo_duty_fair_assign: {
        Args: {
          p_duty_type_ids: number[]
          p_plan_id: number
          p_student_ids: number[]
        }
        Returns: undefined
      }
      uni_plan_last_changed: {
        Args: { p_student?: number }
        Returns: {
          changed_at: string
          student_id: number
        }[]
      }
      unread_notification_count: {
        Args: { p_facility_id: number; p_user_id: string }
        Returns: number
      }
      unschedule_planned_round: {
        Args: { p_expected_updated_at: string; p_plan_id: number }
        Returns: undefined
      }
      update_roll_call_mark: {
        Args: {
          p_code: string
          p_color: string
          p_id: number
          p_location_ids?: number[]
          p_name: string
          p_on_tap?: boolean
          p_set_locations?: boolean
          p_set_weight?: boolean
          p_weight?: number
        }
        Returns: undefined
      }
      upsert_push_subscription: {
        Args: {
          p_auth: string
          p_endpoint: string
          p_locale: string
          p_p256dh: string
        }
        Returns: {
          auth: string
          created_at: string
          endpoint: string
          id: number
          locale: string
          p256dh: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "push_subscriptions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      withdraw_pending_uni_plan_submission: {
        Args: { p_student: number }
        Returns: undefined
      }
      withdraw_uni_plan_submission: {
        Args: { p_id: number }
        Returns: undefined
      }
    }
    Enums: {
      announcement_audience: "everyone" | "all_students" | "all_staff" | "group"
      app_role:
        | "pending"
        | "student"
        | "guest"
        | "staff"
        | "facility_admin"
        | "system_admin"
      duty_plan_status: "draft" | "planned" | "active" | "archived"
      group_kind: "group" | "club"
      location_role: "facility" | "uni"
      notification_audience:
        | "user"
        | "all_staff"
        | "student"
        | "group"
        | "all_students"
        | "everyone"
        | "facility_admins"
      scheduled_notification_status:
        | "pending"
        | "delivering"
        | "delivered"
        | "cancelled"
      uni_plan_submission_status:
        | "pending"
        | "confirmed"
        | "rejected"
        | "withdrawn"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      announcement_audience: ["everyone", "all_students", "all_staff", "group"],
      app_role: [
        "pending",
        "student",
        "guest",
        "staff",
        "facility_admin",
        "system_admin",
      ],
      duty_plan_status: ["draft", "planned", "active", "archived"],
      group_kind: ["group", "club"],
      location_role: ["facility", "uni"],
      notification_audience: [
        "user",
        "all_staff",
        "student",
        "group",
        "all_students",
        "everyone",
        "facility_admins",
      ],
      scheduled_notification_status: [
        "pending",
        "delivering",
        "delivered",
        "cancelled",
      ],
      uni_plan_submission_status: [
        "pending",
        "confirmed",
        "rejected",
        "withdrawn",
      ],
    },
  },
} as const
