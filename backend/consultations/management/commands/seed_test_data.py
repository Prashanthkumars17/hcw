"""Seed realistic development/test data for HCW@Home.

Idempotent: re-running does not duplicate existing records.
Designed to be run inside a tenant schema via ``schema_context``.
"""

import random
from datetime import datetime, timedelta, time

from django.core.management.base import BaseCommand
from django.db import transaction
from django_tenants.utils import schema_context
from django.utils import timezone

from users.models import HealthMetric, Organisation, Speciality, User
from consultations.models import (
    Appointment,
    AppointmentRecording,
    AppointmentStatus,
    BookingSlot,
    Consultation,
    CustomField,
    CustomFieldType,
    CustomFieldModel,
    Message,
    Participant,
    Prescription,
    PrescriptionStatus,
    Queue,
    QueueMembership,
    Reason,
    Reminder,
    RecurrencePeriod,
    Type,
)


class Command(BaseCommand):
    help = "Seed realistic test data for manual UI and E2E testing."

    def add_arguments(self, parser):
        parser.add_argument(
            "--schema",
            default="default",
            help="Tenant schema to seed (default: default)",
        )
        parser.add_argument(
            "--password",
            default="Test1234",
            help="Password for all seeded users (default: Test1234)",
        )

    def handle(self, *args, **options):
        schema = options["schema"]
        password = options["password"]

        with schema_context(schema):
            with transaction.atomic():
                self.stdout.write(f"Seeding test data in schema '{schema}'...")
                self._ensure_initial_data(password)
                self._seed_messages()
                self._seed_reminders()
                self._seed_prescriptions()
                self._seed_custom_fields()
                self._seed_health_metrics()
                self._seed_more_organisations()
                self._seed_extra_users(password)
                self._seed_booking_slots()
                self._seed_appointment_recordings()

        self.stdout.write(self.style.SUCCESS("Test data seeding complete."))

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------
    def _get_or_create_user(self, email, defaults=None, password=None, update_fields=None):
        user, created = User.objects.get_or_create(
            email=email,
            defaults=defaults or {},
        )
        if created and password:
            user.set_password(password)
            user.save(update_fields=["password"])
        elif not created and update_fields:
            for field in update_fields:
                if field in defaults:
                    setattr(user, field, defaults[field])
            user.save(update_fields=update_fields)
        return user, created

    def _get_or_create_org(self, name, defaults=None):
        org, created = Organisation.objects.get_or_create(
            name=name,
            defaults=defaults or {},
        )
        return org, created

    def _get_or_create_speciality(self, name, defaults=None):
        spec, created = Speciality.objects.get_or_create(
            name=name,
            defaults=defaults or {},
        )
        return spec, created

    def _get_or_create_queue(self, name, defaults=None):
        queue, created = Queue.objects.get_or_create(
            name=name,
            defaults=defaults or {},
        )
        return queue, created

    def _get_or_create_reason(self, name, defaults=None):
        reason, created = Reason.objects.get_or_create(
            name=name,
            defaults=defaults or {},
        )
        return reason, created

    def _get_or_create_consultation(self, title, defaults=None):
        consultation, created = Consultation.objects.get_or_create(
            title=title,
            defaults=defaults or {},
        )
        return consultation, created

    def _get_or_create_appointment(self, title, defaults=None):
        appointment, created = Appointment.objects.get_or_create(
            title=title,
            defaults=defaults or {},
        )
        return appointment, created

    def _get_or_create_participant(self, appointment, user, defaults=None):
        participant, created = Participant.objects.get_or_create(
            appointment=appointment,
            user=user,
            defaults=defaults or {},
        )
        return participant, created

    def _update_user_locations(self):
        updates = [
            ("dr.martin@example.com", {"city": "Genève", "country": "Suisse", "location": "46.2044,6.1432"}),
            ("dr.bernard@example.com", {"city": "Lausanne", "country": "Suisse", "location": "46.5197,6.6323"}),
            ("dr.duval@example.com", {"city": "Zurich", "country": "Suisse", "location": "47.3769,8.5417"}),
            ("jean.dupont@example.com", {"city": "Genève", "country": "Suisse", "location": "46.2084,6.1424"}),
            ("marie.leclerc@example.com", {"city": "Lausanne", "country": "Suisse", "location": "46.5197,6.6323"}),
            ("ahmed.benali@example.com", {"city": "Zurich", "country": "Suisse", "location": "47.3769,8.5417"}),
            ("laura.rossi@example.com", {"city": "Lugano", "country": "Suisse", "location": "46.0037,8.9511"}),
        ]
        for email, fields in updates:
            user = User.objects.filter(email=email).first()
            if user:
                for field, value in fields.items():
                    setattr(user, field, value)
                user.save(update_fields=list(fields.keys()))

    # ------------------------------------------------------------------
    # Step 1: ensure core initial data exists
    # ------------------------------------------------------------------
    def _ensure_initial_data(self, password):
        if User.objects.filter(email="admin@example.com").exists():
            self.stdout.write("Initial data already present, ensuring location data is up to date...")
            self._update_user_locations()
            return

        self.stdout.write("Seeding core users, orgs, specialities, queues, reasons...")

        org, _ = self._get_or_create_org(
            "HealthBridge International",
            {
                "street": "Rue Gabrielle-Perret-Gentil 4",
                "city": "Genève",
                "postal_code": "1205",
                "country": "Suisse",
                "is_main": True,
                "primary_color_patient": "#0891b2",
                "primary_color_practitioner": "#0891b2",
            },
        )

        admin, _ = self._get_or_create_user(
            "admin@example.com",
            {
                "first_name": "Admin",
                "last_name": "System",
                "is_active": True,
                "is_staff": True,
                "is_superuser": True,
                "is_practitioner": True,
                "is_first_login": False,
                "temporary": False,
                "communication_method": "email",
                "timezone": "Europe/Zurich",
                "main_organisation": org,
            },
            password=password,
        )

        practitioners = []
        for i, (first, last, email, title, city, country, lat, lng, spec_idx) in enumerate([
            ("Sophie", "Martin", "dr.martin@example.com", "General Practitioner", "Genève", "Suisse", 46.2044, 6.1432, 0),
            ("Marc", "Bernard", "dr.bernard@example.com", "Cardiologist", "Lausanne", "Suisse", 46.5197, 6.6323, 1),
            ("Claire", "Duval", "dr.duval@example.com", "Dermatologist", "Zurich", "Suisse", 47.3769, 8.5417, 2),
            ("Jean", "Dubois", "dr.dubois@example.com", "General Practitioner", "Bern", "Suisse", 46.9480, 7.4474, 0),
            ("Anna", "Müller", "dr.muller@example.com", "Cardiologist", "Basel", "Suisse", 47.5596, 7.5886, 1),
            ("Luca", "Rossi", "dr.rossi@example.com", "Dermatologist", "Lugano", "Suisse", 46.0037, 8.9511, 2),
            ("Emma", "Schmidt", "dr.schmidt@example.com", "General Practitioner", "Geneva", "Suisse", 46.2102, 6.1418, 0),
            ("Noah", "Fischer", "dr.fischer@example.com", "Cardiologist", "Winterthur", "Suisse", 47.5055, 8.7249, 1),
            ("Mia", "Weber", "dr.weber@example.com", "Dermatologist", "St. Gallen", "Suisse", 47.4239, 9.3748, 2),
            ("Liam", "Berger", "dr.berger@example.com", "General Practitioner", "Lucerne", "Suisse", 47.0502, 8.3093, 0),
        ], start=2):
            practitioner, _ = self._get_or_create_user(
                email,
                {
                    "first_name": first,
                    "last_name": last,
                    "is_active": True,
                    "is_staff": False,
                    "is_superuser": False,
                    "is_practitioner": True,
                    "is_first_login": False,
                    "temporary": False,
                    "job_title": title,
                    "communication_method": "email",
                    "timezone": "Europe/Zurich",
                    "city": city,
                    "country": country,
                    "street": f"Rue Example {i}",
                    "postal_code": f"100{i}",
                    "location": f"{lat},{lng}",
                    "main_organisation": org,
                },
                password=password,
            )
            practitioner.specialities.add(specialities[spec_idx])
            practitioners.append(practitioner)

        patients = []
        for i, (first, last, email, city, country, lat, lng, comm) in enumerate([
            ("Jean", "Dupont", "jean.dupont@example.com", "Genève", "Suisse", 46.2084, 6.1424, "email"),
            ("Marie", "Leclerc", "marie.leclerc@example.com", "Lausanne", "Suisse", 46.5197, 6.6323, "email"),
            ("Ahmed", "Benali", "ahmed.benali@example.com", "Zurich", "Suisse", 47.3769, 8.5417, "sms"),
            ("Laura", "Rossi", "laura.rossi@example.com", "Lugano", "Suisse", 46.0037, 8.9511, "email"),
            ("Thomas", "Meyer", "thomas.meyer@example.com", "Bern", "Suisse", 46.9480, 7.4474, "email"),
            ("Sophie", "Kowalski", "sophie.kowalski@example.com", "Basel", "Suisse", 47.5596, 7.5886, "email"),
            ("Hassan", "Yilmaz", "hassan.yilmaz@example.com", "St. Gallen", "Suisse", 47.4239, 9.3748, "sms"),
            ("Elena", "Virtanen", "elena.virtanen@example.com", "Lucerne", "Suisse", 47.0502, 8.3093, "email"),
            ("Marco", "Giovanni", "marco.giovanni@example.com", "Geneva", "Suisse", 46.2102, 6.1418, "email"),
            ("Sarah", "Johnson", "sarah.johnson@example.com", "Winterthur", "Suisse", 47.5055, 8.7249, "email"),
        ], start=10):
            patient, _ = self._get_or_create_user(
                email,
                {
                    "first_name": first,
                    "last_name": last,
                    "is_active": True,
                    "is_staff": False,
                    "is_superuser": False,
                    "is_practitioner": False,
                    "is_first_login": False,
                    "temporary": False,
                    "communication_method": comm,
                    "timezone": "Europe/Zurich",
                    "city": city,
                    "country": country,
                    "street": f"Avenue Example {i}",
                    "postal_code": f"100{i}",
                    "location": f"{lat},{lng}",
                    "main_organisation": org,
                },
                password=password,
            )
            patients.append(patient)

        # Anonymous/temporary patient
        anon, _ = self._get_or_create_user(
            None,
            {
                "first_name": "Patient",
                "last_name": "Anonymous",
                "is_active": True,
                "is_staff": False,
                "is_superuser": False,
                "is_practitioner": False,
                "is_first_login": True,
                "temporary": True,
                "communication_method": "email",
                "timezone": "Europe/Zurich",
            },
        )

        specialities = []
        for name in ["General Medicine", "Cardiology", "Dermatology"]:
            spec, _ = self._get_or_create_speciality(name)
            specialities.append(spec)

        queues = []
        for name in ["General Medicine", "Cardiology", "Dermatology"]:
            queue, _ = self._get_or_create_queue(name)
            queues.append(queue)

        reasons = []
        reason_data = [
            ("General consultation", 30, "queue", specialities[0], None, queues[0]),
            ("Prescription renewal", 15, "queue", specialities[0], None, queues[0]),
            ("Sick leave certificate", 15, "queue", specialities[0], None, queues[0]),
            ("Post-surgery follow-up", 30, "user", specialities[0], practitioners[0], None),
            ("Cardiac check-up", 45, "queue", specialities[1], None, queues[1]),
            ("ECG review", 20, "user", specialities[1], practitioners[1], None),
            ("Pre-operative assessment", 60, "queue", specialities[1], None, queues[1]),
            ("Skin lesion evaluation", 30, "queue", specialities[2], None, queues[2]),
            ("Acne treatment follow-up", 20, "user", specialities[2], practitioners[2], None),
            ("Eczema management", 30, "queue", specialities[2], None, queues[2]),
        ]
        for name, duration, assignment_method, speciality, user_assignee, queue_assignee in reason_data:
            reason, _ = self._get_or_create_reason(
                name,
                {
                    "duration": duration,
                    "assignment_method": assignment_method,
                    "speciality": speciality,
                    "user_assignee": user_assignee,
                    "queue_assignee": queue_assignee,
                    "is_active": True,
                },
            )
            reasons.append(reason)

        # Create consultations and appointments
        now = timezone.now()
        consultation_data = [
            ("Post-operative knee follow-up", patients[0], practitioners[0], "Patient had ACL surgery. Rehabilitation follow-up and wound healing check.", False),
            ("Annual cardiac assessment", patients[1], practitioners[1], "Annual check-up following atrial fibrillation episode.", True),
            ("Dermatology consultation - suspicious mole", patients[2], practitioners[2], "Patient concerned about a mole that changed shape.", True),
            ("Chronic treatment prescription renewal", patients[3], practitioners[0], "Quarterly renewal of hypertension and type 2 diabetes treatment.", True),
            ("Pre-consultation cardiac surgery", patients[4], practitioners[1], "Pre-operative preparation and assessment.", True),
            ("Chronic eczema follow-up", patients[5], practitioners[2], "Topical corticosteroid treatment review.", True),
            ("Chronic back pain management", patients[6], practitioners[3], "Lower back pain evaluation and physiotherapy plan.", True),
            ("Hypertension monitoring", patients[7], practitioners[4], "Blood pressure follow-up and medication adjustment.", True),
            ("Diabetes type 2 follow-up", patients[8], practitioners[0], "HbA1c review and lifestyle counseling.", True),
            ("Psoriasis treatment evaluation", patients[9], practitioners[5], "Topical treatment efficacy review.", True),
            ("Post-COVID respiratory follow-up", patients[0], practitioners[3], "Follow-up after COVID with bronchial complications.", True),
            ("Arrhythmia investigation", patients[1], practitioners[4], "Palpitations and irregular heartbeat evaluation.", True),
            ("Vaccination schedule review", patients[2], practitioners[0], "Routine vaccination update for adult patient.", True),
            ("Allergy testing results", patients[3], practitioners[5], "Results review from recent allergy panel.", True),
            ("Anxiety and insomnia management", patients[4], practitioners[6], "Sleep study review and CBT plan.", True),
            ("Sports injury rehabilitation", patients[5], practitioners[7], "Knee injury follow-up after sports accident.", True),
            ("Skin rash evaluation", patients[6], practitioners[8], "Unexplained rash on torso and arms.", True),
            ("Palpitations evaluation", patients[7], practitioners[1], "Heart rhythm monitoring and ECG review.", True),
            ("Migraine management", patients[8], practitioners[0], "Chronic migraine prophylaxis review.", True),
        ]

        consultations = []
        for title, beneficiary, created_by, description, visible in consultation_data:
            if created_by.job_title and "Cardio" in created_by.job_title:
                queue = queues[1]
            elif created_by.job_title and "Derm" in created_by.job_title:
                queue = queues[2]
            else:
                queue = queues[0]
            consultation, _ = self._get_or_create_consultation(
                title,
                {
                    "beneficiary": beneficiary,
                    "created_by": created_by,
                    "owned_by": created_by,
                    "visible_by_patient": visible,
                    "description": description,
                    "group": queue,
                },
            )
            consultations.append(consultation)

        # Create appointments
        base_date = now + timedelta(days=1)
        appointment_templates = [
            ("Wound healing check D+10", consultations[0], practitioners[0], base_date + timedelta(days=1, hours=2), 30),
            ("Control echocardiography", consultations[1], practitioners[1], base_date + timedelta(days=2, hours=3), 60),
            ("Mole dermoscopy", consultations[2], practitioners[2], base_date + timedelta(days=3, hours=1), 30),
            ("Prescription renewal teleconsultation", consultations[3], practitioners[0], base_date + timedelta(days=1, hours=4), 20),
            ("Cardiac stress test", consultations[4], practitioners[4], base_date + timedelta(days=4, hours=2), 45),
            ("Eczema topical review", consultations[5], practitioners[5], base_date + timedelta(days=2, hours=5), 20),
            ("Back pain physiotherapy", consultations[6], practitioners[3], base_date + timedelta(days=3, hours=3), 30),
            ("Blood pressure check", consultations[7], practitioners[4], base_date + timedelta(days=1, hours=6), 20),
            ("Diabetes follow-up", consultations[8], practitioners[0], base_date + timedelta(days=5, hours=2), 30),
            ("Psoriasis cream review", consultations[9], practitioners[5], base_date + timedelta(days=2, hours=4), 20),
            ("Post-COVID lung check", consultations[10], practitioners[3], base_date + timedelta(days=3, hours=5), 30),
            ("ECG monitoring", consultations[11], practitioners[4], base_date + timedelta(days=1, hours=7), 20),
            ("Vaccine review", consultations[12], practitioners[0], base_date + timedelta(days=4, hours=3), 15),
            ("Allergy results review", consultations[13], practitioners[5], base_date + timedelta(days=2, hours=6), 20),
            ("Sleep study review", consultations[14], practitioners[6], base_date + timedelta(days=5, hours=4), 30),
            ("Knee rehab session", consultations[15], practitioners[7], base_date + timedelta(days=3, hours=7), 30),
            ("Skin rash check", consultations[16], practitioners[8], base_date + timedelta(days=1, hours=8), 20),
            ("Heart rhythm check", consultations[17], practitioners[1], base_date + timedelta(days=4, hours=5), 20),
            ("Migraine prophylaxis review", consultations[18], practitioners[0], base_date + timedelta(days=2, hours=9), 20),
        ]

        appointments = []
        for title, consultation, created_by, scheduled_at, duration in appointment_templates:
            appointment, _ = self._get_or_create_appointment(
                title,
                {
                    "consultation": consultation,
                    "created_by": created_by,
                    "status": AppointmentStatus.scheduled,
                    "type": Type.online,
                    "scheduled_at": scheduled_at,
                    "end_expected_at": scheduled_at + timedelta(minutes=duration),
                },
            )
            appointments.append(appointment)

        # Create participants for each appointment
        for appointment in appointments:
            consultation = appointment.consultation
            if consultation and consultation.beneficiary:
                self._get_or_create_participant(
                    appointment,
                    consultation.beneficiary,
                    {"is_active": True, "is_invited": True, "is_confirmed": True, "is_notified": True, "is_consultation_visible": True},
                )
                owner = consultation.owned_by or consultation.created_by
                self._get_or_create_participant(
                    appointment,
                    owner,
                    {"is_active": True, "is_invited": True, "is_confirmed": True, "is_notified": False, "is_consultation_visible": True},
                )

        # Queue memberships
        for practitioner in practitioners:
            for queue in queues:
                QueueMembership.objects.get_or_create(queue=queue, user=practitioner)

        self.stdout.write("Core data seeded.")

    # ------------------------------------------------------------------
    # Step 2: messages
    # ------------------------------------------------------------------
    def _seed_messages(self):
        if Message.objects.exists():
            self.stdout.write("Messages already present, skipping.")
            return

        self.stdout.write("Seeding consultation messages...")
        now = timezone.now()

        consultations = Consultation.objects.all()[:10]
        for consultation in consultations:
            if not consultation.beneficiary:
                continue

            Message.objects.create(
                consultation=consultation,
                created_by=consultation.beneficiary,
                content=random.choice([
                    "Hello doctor, I have a question about my treatment.",
                    "I'm feeling better since the last consultation.",
                    "Can we discuss the side effects I've been experiencing?",
                    "I wanted to follow up on the test results.",
                    "Thank you for the prescription, it's working well.",
                ]),
                created_at=now - timedelta(hours=random.randint(1, 48)),
            )

            Message.objects.create(
                consultation=consultation,
                created_by=consultation.owned_by or consultation.created_by,
                content=random.choice([
                    "Hello, I'm reviewing your file now. How can I help?",
                    "That's good to hear. Let's continue the current treatment.",
                    "The side effects should subside in a few days. If they persist, please let me know.",
                    "I've reviewed your results. Everything looks normal.",
                    "Please continue the medication as prescribed and schedule a follow-up in 2 weeks.",
                ]),
                created_at=now - timedelta(hours=random.randint(0, 47)),
            )

            if random.choice([True, False]):
                Message.objects.create(
                    consultation=consultation,
                    created_by=consultation.beneficiary,
                    content="I have one more question about the dosage.",
                    created_at=now - timedelta(minutes=random.randint(30, 120)),
                )
                Message.objects.create(
                    consultation=consultation,
                    created_by=consultation.owned_by or consultation.created_by,
                    content="The dosage is correct. Take it once daily with food.",
                    created_at=now - timedelta(minutes=random.randint(10, 60)),
                )

        self.stdout.write(f"Seeded {Message.objects.count()} messages.")

    # ------------------------------------------------------------------
    # Step 3: reminders
    # ------------------------------------------------------------------
    def _seed_reminders(self):
        if Reminder.objects.exists():
            self.stdout.write("Reminders already present, skipping.")
            return

        self.stdout.write("Seeding reminders...")
        now = timezone.now()

        consultations = Consultation.objects.filter(closed_at__isnull=True)[:8]
        for consultation in consultations:
            if not consultation.beneficiary:
                continue

            Reminder.objects.create(
                title=f"Follow-up: {consultation.title}",
                description="Don't forget your upcoming appointment.",
                consultation=consultation,
                recipient=consultation.beneficiary,
                created_by=consultation.created_by,
                scheduled_at=now + timedelta(days=random.randint(1, 14)),
                is_recurring=False,
                is_active=True,
            )

            Reminder.objects.create(
                title="Urgent: Medication reminder",
                description="Take your medication now.",
                consultation=consultation,
                recipient=consultation.beneficiary,
                created_by=consultation.created_by,
                scheduled_at=now + timedelta(minutes=random.randint(5, 60)),
                is_recurring=False,
                is_active=True,
            )

            Reminder.objects.create(
                title=f"Weekly check-in: {consultation.title}",
                description="Weekly health check-in reminder.",
                consultation=consultation,
                recipient=consultation.beneficiary,
                created_by=consultation.created_by,
                scheduled_at=now + timedelta(days=1),
                is_recurring=True,
                recurrence_interval=1,
                recurrence_period=RecurrencePeriod.week,
                recurrence_count=4,
                is_active=True,
            )

        self.stdout.write(f"Seeded {Reminder.objects.count()} reminders.")

    # ------------------------------------------------------------------
    # Step 4: booking slots
    # ------------------------------------------------------------------
    def _seed_booking_slots(self):
        if BookingSlot.objects.exists():
            self.stdout.write("Booking slots already present, skipping.")
            return

        self.stdout.write("Seeding booking slots...")
        practitioners = User.objects.filter(is_practitioner=True, is_active=True)
        today = timezone.now().date()

        slot_configs = [
            (time(8, 0), time(12, 0), None, None, True, True, True, True, True, False, False, today + timedelta(days=30)),
            (time(13, 0), time(17, 0), None, None, True, True, True, True, True, False, False, today + timedelta(days=30)),
            (time(9, 0), time(13, 0), time(12, 0), time(13, 0), True, True, True, False, False, True, False, today + timedelta(days=14)),
            (time(8, 0), time(16, 0), time(12, 0), time(13, 0), False, False, False, False, False, True, True, today + timedelta(days=14)),
            (time(10, 0), time(14, 0), None, None, True, True, True, True, True, True, True, today + timedelta(days=60)),
        ]

        count = 0
        for practitioner in practitioners:
            for start, end, start_break, end_break, mon, tue, wed, thu, fri, sat, sun, valid_until in slot_configs:
                BookingSlot.objects.get_or_create(
                    user=practitioner,
                    created_by=practitioner,
                    start_time=start,
                    end_time=end,
                    start_break=start_break,
                    end_break=end_break,
                    monday=mon,
                    tuesday=tue,
                    wednesday=wed,
                    thursday=thu,
                    friday=fri,
                    saturday=sat,
                    sunday=sun,
                    valid_until=valid_until,
                )
                count += 1

        self.stdout.write(f"Seeded {count} booking slot configurations.")

    # ------------------------------------------------------------------
    # Step 5: prescriptions
    # ------------------------------------------------------------------
    def _seed_prescriptions(self):
        if Prescription.objects.exists():
            self.stdout.write("Prescriptions already present, skipping.")
            return

        self.stdout.write("Seeding prescriptions...")
        now = timezone.now()
        consultations = Consultation.objects.filter(closed_at__isnull=True)[:5]

        meds = [
            ("Amoxicillin 500mg", "1 capsule 3x/day", "7 days"),
            ("Ibuprofen 400mg", "1 tablet 2x/day", "10 days"),
            ("Atorvastatin 20mg", "1 tablet 1x/day", "30 days"),
            ("Metformin 850mg", "1 tablet 2x/day", "30 days"),
            ("Lisinopril 10mg", "1 tablet 1x/day", "30 days"),
            ("Omeprazole 20mg", "1 capsule 1x/day", "14 days"),
            ("Salbutamol inhaler", "2 puffs as needed", "30 days"),
            ("Diclofenac 50mg", "1 tablet 2x/day", "7 days"),
        ]

        count = 0
        for consultation in consultations:
            if not consultation.beneficiary:
                continue
            med_name, dosage, duration = random.choice(meds)
            Prescription.objects.create(
                consultation=consultation,
                created_by=consultation.created_by,
                medication_name=med_name,
                dosage=dosage,
                duration=duration,
                instructions="Take with food. Do not exceed recommended dose.",
                status=PrescriptionStatus.prescribed,
                prescribed_at=now - timedelta(days=random.randint(0, 7)),
            )
            count += 1

        self.stdout.write(f"Seeded {count} prescriptions.")

    # ------------------------------------------------------------------
    # Step 6: custom fields
    # ------------------------------------------------------------------
    def _seed_custom_fields(self):
        if CustomField.objects.exists():
            self.stdout.write("Custom fields already present, skipping.")
            return

        self.stdout.write("Seeding custom fields...")
        custom_fields_data = [
            ("Patient height", CustomFieldType.short_text, CustomFieldModel.patient, None, True, None),
            ("Patient weight", CustomFieldType.short_text, CustomFieldModel.patient, None, True, None),
            ("Blood type", CustomFieldType.list, CustomFieldModel.patient, None, True, ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]),
            ("Allergies", CustomFieldType.long_text, CustomFieldModel.patient, None, True, None),
            ("Consultation notes", CustomFieldType.long_text, CustomFieldModel.consultation, None, False, None),
            ("Pain level", CustomFieldType.number, CustomFieldModel.consultation, None, True, None),
            ("Follow-up date", CustomFieldType.date, CustomFieldModel.consultation, None, False, None),
            ("Insurance number", CustomFieldType.short_text, CustomFieldModel.patient, None, True, None),
        ]

        for name, field_type, target_model, reason, is_public, options in custom_fields_data:
            CustomField.objects.create(
                name=name,
                field_type=field_type,
                target_model=target_model,
                reason=reason,
                is_public=is_public,
                ordering=0,
                options=options,
            )

        self.stdout.write(f"Seeded {len(custom_fields_data)} custom fields.")

    # ------------------------------------------------------------------
    # Step 7: health metrics
    # ------------------------------------------------------------------
    def _seed_health_metrics(self):
        if HealthMetric.objects.exists():
            self.stdout.write("Health metrics already present, skipping.")
            return

        self.stdout.write("Seeding health metrics...")
        patients = User.objects.filter(is_practitioner=False, is_active=True)[:8]
        now = timezone.now()
        practitioner = User.objects.filter(is_practitioner=True).first()

        for patient in patients:
            for _ in range(random.randint(2, 5)):
                HealthMetric.objects.create(
                    user=patient,
                    created_by=practitioner,
                    measured_by=practitioner,
                    measured_at=now - timedelta(days=random.randint(1, 90)),
                    source=random.choice(["manual", "device"]),
                    notes="Routine check-up measurement.",
                )

        self.stdout.write(f"Seeded health metrics for {patients.count()} patients.")

        self.stdout.write("Seeding health metrics...")
        patients = User.objects.filter(is_practitioner=False, is_active=True)[:8]
        now = timezone.now()
        practitioner = User.objects.filter(is_practitioner=True).first()

        for patient in patients:
            for _ in range(random.randint(2, 5)):
                HealthMetric.objects.create(
                    user=patient,
                    created_by=practitioner,
                    measured_by=practitioner,
                    measured_at=now - timedelta(days=random.randint(1, 90)),
                    source=random.choice(["manual", "device"]),
                    notes="Routine check-up measurement.",
                )

        self.stdout.write(f"Seeded health metrics for {patients.count()} patients.")

    # ------------------------------------------------------------------
    # Step 8: more organisations for location search
    # ------------------------------------------------------------------
    def _seed_more_organisations(self):
        if Organisation.objects.count() > 1:
            self.stdout.write("Multiple organisations already present, skipping.")
            return

        self.stdout.write("Seeding additional organisations...")
        org_data = [
            ("Clinique de Genève", "Rue de la Conférence 12", "Genève", "1207", "Suisse", 46.2201, 6.1432),
            ("Hôpital de Lausanne", "Avenue de Beaumont 31", "Lausanne", "1011", "Suisse", 46.5219, 6.6326),
            ("Klinik Zurich", "Bahnhofstrasse 45", "Zurich", "8001", "Suisse", 47.3696, 8.5392),
            ("Spital Bern", "Schwanengasse 11", "Bern", "3011", "Suisse", 46.9480, 7.4474),
            ("Hôpital Riviera", "Rue du Simplon 22", "Vevey", "1800", "Suisse", 46.4612, 6.8436),
            ("Medical Center Basel", "Kohlenberg 8", "Basel", "4051", "Suisse", 47.5596, 7.5886),
            ("Clinique Montreux", "Rue du Théâtre 5", "Montreux", "1820", "Suisse", 46.4333, 6.9117),
            ("Praxis St. Gallen", "Marktplatz 15", "St. Gallen", "9000", "Suisse", 47.4239, 9.3748),
            ("Cabinet Médical Lausanne", "Avenue de la Gare 3", "Lausanne", "1003", "Suisse", 46.5197, 6.6323),
            ("Medical Hub Geneva", "Chemin des Mines 18", "Genève", "1202", "Suisse", 46.2102, 6.1418),
        ]

        for name, street, city, postal, country, lat, lng in org_data:
            self._get_or_create_org(
                name,
                {
                    "street": street,
                    "city": city,
                    "postal_code": postal,
                    "country": country,
                    "location": f"{lat},{lng}",
                    "is_main": False,
                    "primary_color_patient": "#0891b2",
                    "primary_color_practitioner": "#0891b2",
                },
            )

        self.stdout.write(f"Total organisations: {Organisation.objects.count()}")

    # ------------------------------------------------------------------
    # Step 9: extra users for multi-party testing
    # ------------------------------------------------------------------
    def _seed_extra_users(self, password):
        if User.objects.filter(email__startswith="extra.").exists():
            self.stdout.write("Extra users already present, skipping.")
            return

        self.stdout.write("Seeding extra users for multi-party testing...")
        org = Organisation.objects.first()
        specialities = Speciality.objects.all()

        for i in range(3):
            user, _ = self._get_or_create_user(
                f"extra.practitioner{i}@example.com",
                {
                    "first_name": f"Practitioner{i+1}",
                    "last_name": f"Extra{i+1}",
                    "is_active": True,
                    "is_practitioner": True,
                    "is_first_login": False,
                    "temporary": False,
                    "job_title": random.choice(["General Practitioner", "Cardiologist", "Dermatologist"]),
                    "communication_method": "email",
                    "timezone": "Europe/Zurich",
                    "main_organisation": org,
                    "city": random.choice(["Genève", "Lausanne", "Zurich"]),
                    "country": "Suisse",
                },
                password=password,
            )
            user.specialities.add(random.choice(specialities))

        for i in range(5):
            self._get_or_create_user(
                f"extra.patient{i}@example.com",
                {
                    "first_name": f"Patient{i+1}",
                    "last_name": f"Extra{i+1}",
                    "is_active": True,
                    "is_practitioner": False,
                    "is_first_login": False,
                    "temporary": False,
                    "communication_method": random.choice(["email", "sms"]),
                    "timezone": "Europe/Zurich",
                    "main_organisation": org,
                    "city": random.choice(["Genève", "Lausanne", "Zurich", "Bern", "Basel"]),
                    "country": "Suisse",
                },
                password=password,
            )

        self.stdout.write(f"Total users: {User.objects.count()}")

    # ------------------------------------------------------------------
    # Step 10: appointment recordings
    # ------------------------------------------------------------------
    def _seed_appointment_recordings(self):
        if AppointmentRecording.objects.exists():
            self.stdout.write("Appointment recordings already present, skipping.")
            return

        self.stdout.write("Seeding appointment recordings...")
        appointments = Appointment.objects.filter(status=AppointmentStatus.scheduled)[:3]
        for appointment in appointments:
            AppointmentRecording.objects.create(
                appointment=appointment,
                egress_id=f"egress_{random.randint(1000, 9999)}",
                filepath=f"recordings/{appointment.id}/recording_{appointment.id}.mp4",
                mode="screen_recording",
                transcript_text="This is a placeholder transcript for testing PDF export.",
            )

        self.stdout.write(f"Seeded {AppointmentRecording.objects.count()} appointment recordings.")
