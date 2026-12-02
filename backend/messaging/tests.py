from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch, PropertyMock

from constance.test import override_config
from django.test import override_settings
from django_tenants.test.cases import TenantTestCase
from django.utils import timezone
from django.contrib.contenttypes.models import ContentType

from users.models import User, Organisation
from consultations.models import Consultation, Appointment, Participant
from consultations.models import Message as ChatMessage
from messaging.models import (
    Message,
    CommunicationMethod,
    MessagingProvider,
    MessageStatus,
    EmailContentRenderError,
    DEFAULT_NOTIFICATION_MESSAGES,
)
from messaging.providers.email import Main as EmailProvider
from messaging.tasks import _send_with_channel, send_message


class MessageICSAttachmentTestCase(TenantTestCase):
    """Test ICS file generation for appointment messages"""

    def setUp(self):
        """Set up test data"""
        self.organisation = Organisation.objects.create(name="Test Org")

        self.user = User.objects.create_user(
            email="doctor@example.com",
                        first_name="Dr. John",
            last_name="Doe",
            communication_method=CommunicationMethod.email,
            main_organisation=self.organisation,
        )

        self.patient = User.objects.create_user(
            email="patient@example.com",
                        first_name="Jane",
            last_name="Smith",
            communication_method=CommunicationMethod.email,
            main_organisation=self.organisation,
        )

        self.consultation = Consultation.objects.create(
            title="Initial Consultation",
            description="First consultation for the patient",
            created_by=self.user,
            beneficiary=self.patient,
        )

        self.appointment = Appointment.objects.create(
            title="Follow-up Appointment",
            consultation=self.consultation,
            scheduled_at=timezone.now() + timedelta(days=1),
            end_expected_at=timezone.now() + timedelta(days=1, hours=1),
            created_by=self.user,
            type="online",
        )

        self.participant = Participant.objects.create(
            appointment=self.appointment,
            user=self.patient,
        )

    def test_ics_attachment_for_participant(self):
        """Test that ICS file is generated when content_object is a Participant"""
        content_type = ContentType.objects.get_for_model(Participant)

        message = Message.objects.create(
            subject="Your appointment reminder",
            content="You have an upcoming appointment",
            communication_method=CommunicationMethod.email,
            recipient_email=self.patient.email,
            sent_to=self.patient,
            sent_by=self.user,
            content_type=content_type,
            object_id=self.participant.pk,
        )

        ics_data = message.ics_attachment
        self.assertIsNotNone(ics_data)

        filename, content, mime_type = ics_data

        self.assertEqual(filename, f"appointment_{self.appointment.pk}.ics")
        self.assertEqual(mime_type, "text/calendar")

        self.assertIn("BEGIN:VCALENDAR", content)
        self.assertIn("BEGIN:VEVENT", content)
        self.assertIn("END:VEVENT", content)
        self.assertIn("END:VCALENDAR", content)
        self.assertIn(f"UID:appointment-{self.appointment.pk}@", content)
        self.assertIn("SUMMARY:Follow-up Appointment", content)
        self.assertIn("DTSTART:", content)
        self.assertIn("DTEND:", content)

    def test_ics_attachment_for_appointment(self):
        """Test that ICS file is generated when content_object is an Appointment"""
        content_type = ContentType.objects.get_for_model(Appointment)

        message = Message.objects.create(
            subject="Your appointment reminder",
            content="You have an upcoming appointment",
            communication_method=CommunicationMethod.email,
            recipient_email=self.patient.email,
            sent_to=self.patient,
            sent_by=self.user,
            content_type=content_type,
            object_id=self.appointment.pk,
        )

        ics_data = message.ics_attachment
        self.assertIsNotNone(ics_data)

        filename, content, mime_type = ics_data
        self.assertEqual(filename, f"appointment_{self.appointment.pk}.ics")

    def test_no_ics_attachment_for_non_appointment(self):
        """Test that ICS file is NOT generated for non-appointment messages"""
        content_type = ContentType.objects.get_for_model(Consultation)

        message = Message.objects.create(
            subject="Consultation update",
            content="Your consultation has been updated",
            communication_method=CommunicationMethod.email,
            recipient_email=self.patient.email,
            sent_to=self.patient,
            sent_by=self.user,
            content_type=content_type,
            object_id=self.consultation.pk,
        )

        ics_data = message.ics_attachment
        self.assertIsNone(ics_data)

    def test_ics_attachment_without_content_object(self):
        """Test that ICS file is NOT generated when there's no content_object"""
        message = Message.objects.create(
            subject="General message",
            content="This is a general message",
            communication_method=CommunicationMethod.email,
            recipient_email=self.patient.email,
            sent_to=self.patient,
            sent_by=self.user,
        )

        ics_data = message.ics_attachment
        self.assertIsNone(ics_data)


class EmailProviderSendTests(TenantTestCase):
    """Verify the email provider resolves the sender and recipient the way the
    production OTP flow depends on it.

    Production facts being pinned here:
      * ``from_email`` comes from the database MessagingProvider and takes
        precedence over ``DEFAULT_FROM_EMAIL`` (so re-provisioning the SMTP
        sender address actually wins);
      * ``EMAIL_RECIPIENT_OVERRIDE`` redirects delivery to a single mailbox
        when set (test/sandbox), without changing the From address.
    """

    def setUp(self):
        self.organisation = Organisation.objects.create(
            name="HCW@Home", is_main=True
        )

    def _make_patient(self):
        return User.objects.create_user(
            email="marie.leclerc@example.com",
            first_name="Marie",
            last_name="Leclerc",
            communication_method=CommunicationMethod.email,
            main_organisation=self.organisation,
        )

    def _new_otp_message(self, patient):
        # Instantiated, not saved: avoids the post_save signal (which would hand
        # the message to Celery) and isolates the provider's send() logic.
        # Linked to the user, as the production OTP message is: the e-mail body
        # of `your_authentication_code` reads `obj`, which is the recipient.
        return Message(
            sent_to=patient,
            template_system_name="your_authentication_code",
            content_type=ContentType.objects.get_for_model(User),
            object_id=patient.pk,
        )

    def _patch_renders(self):
        return [
            patch.object(
                Message, "render_subject",
                new_callable=PropertyMock, return_value="Your confirmation code",
            ),
            patch.object(
                Message, "render_content",
                new_callable=PropertyMock, return_value="Code: 123456",
            ),
            patch.object(
                Message, "render_full_html",
                new_callable=PropertyMock, return_value="<p>Code: 123456</p>",
            ),
            patch.object(Message, "get_email_logo", return_value=None),
            patch.object(
                Message, "ics_attachment",
                new_callable=PropertyMock, return_value=None,
            ),
        ]

    @override_settings(EMAIL_RECIPIENT_OVERRIDE="anand@waruwenjo.com")
    @patch("messaging.providers.email.EmailWithInlineImages")
    def test_override_redirects_recipient_and_uses_provider_from(self, mock_email_cls):
        provider = MessagingProvider.objects.create(
            name="email",
            communication_method=CommunicationMethod.email,
            from_email="anand@waruwenjo.com",
            is_active=True,
            priority=0,
        )
        patient = self._make_patient()
        message = self._new_otp_message(patient)

        # The real recipient is a non-existent mailbox.
        self.assertEqual(message.email, "marie.leclerc@example.com")

        patches = self._patch_renders()
        for p in patches:
            p.start()
        try:
            provider.instance.send(message)
        finally:
            for p in patches:
                p.stop()

        kwargs = mock_email_cls.call_args.kwargs
        # From address matches the SMTP-authenticated sender, not a default.
        self.assertEqual(kwargs["from_email"], "anand@waruwenjo.com")
        # OTP is delivered to the real mailbox instead of the example.com address.
        self.assertEqual(kwargs["to"], ["anand@waruwenjo.com"])

    @override_settings(EMAIL_RECIPIENT_OVERRIDE="", DEFAULT_FROM_EMAIL="fallback@h.c")
    @patch("messaging.providers.email.EmailWithInlineImages")
    def test_no_override_keeps_recipient_and_falls_back_from(self, mock_email_cls):
        # No sender configured on the provider -> falls back to DEFAULT_FROM_EMAIL.
        provider = MessagingProvider.objects.create(
            name="email",
            communication_method=CommunicationMethod.email,
            from_email=None,
            is_active=True,
            priority=0,
        )
        patient = self._make_patient()
        message = self._new_otp_message(patient)

        patches = self._patch_renders()
        for p in patches:
            p.start()
        try:
            provider.instance.send(message)
        finally:
            for p in patches:
                p.stop()

        kwargs = mock_email_cls.call_args.kwargs
        self.assertEqual(kwargs["from_email"], "fallback@h.c")
        self.assertEqual(kwargs["to"], ["marie.leclerc@example.com"])


class NewMessageNotificationEmailRenderFailureTests(TenantTestCase):
    """A failing e-mail-only body must fail the send, never leak the message.

    ``new_message_notification`` deliberately keeps the consultation message out
    of its e-mail body, while the shared ``template_content`` and
    ``template_content_html`` still carry it for SMS, WhatsApp and in-app
    notifications. When the e-mail body cannot be rendered the renderers must
    therefore raise ``EmailContentRenderError`` instead of falling back to those
    shared bodies.
    """

    CONFIDENTIAL = "CONFIDENTIAL_MESSAGE_BODY_84721"

    # Syntactically invalid Jinja2: the real renderer runs and fails the way a
    # bad edit or a bad translation would make it fail.
    BROKEN_EMAIL_BODY = {
        "email_template_content": "{% if %}",
        "email_template_content_html": "{% if %}",
    }

    def setUp(self):
        self.organisation = Organisation.objects.create(
            name="HCW@Home", is_main=True
        )
        self.practitioner = User.objects.create_user(
            email="doctor@example.com",
            first_name="Dr. John",
            last_name="Doe",
            communication_method=CommunicationMethod.email,
            main_organisation=self.organisation,
        )
        self.patient = User.objects.create_user(
            email="patient@example.com",
            first_name="Jane",
            last_name="Smith",
            communication_method=CommunicationMethod.email,
            main_organisation=self.organisation,
        )
        self.consultation = Consultation.objects.create(
            title="Health",
            created_by=self.practitioner,
            beneficiary=self.patient,
        )
        self.chat_message = ChatMessage.objects.create(
            consultation=self.consultation,
            created_by=self.practitioner,
            content=self.CONFIDENTIAL,
        )

    def _broken_email_body(self):
        """Break this event's e-mail body only; other events stay untouched."""
        return patch.dict(
            DEFAULT_NOTIFICATION_MESSAGES["new_message_notification"],
            self.BROKEN_EMAIL_BODY,
        )

    def _notification_message(self, save=False):
        message = Message(
            sent_to=self.patient,
            sent_by=self.practitioner,
            template_system_name="new_message_notification",
            communication_method=CommunicationMethod.email,
            content_type=ContentType.objects.get_for_model(ChatMessage),
            object_id=self.chat_message.pk,
        )
        if save:
            # The post_save signal would hand the message to Celery and to the
            # websocket layer; neither is part of what is under test.
            with patch("messaging.signals.send_message"), patch(
                "messaging.signals.async_to_sync"
            ):
                message.save()
        return message

    def test_failing_email_body_returns_no_message_content(self):
        """Plain text, HTML and the full document all fail instead of leaking."""
        message = self._notification_message()

        with self._broken_email_body():
            for prop in (
                "render_email_content",
                "render_email_content_html",
                "render_full_html",
            ):
                with self.subTest(prop=prop):
                    try:
                        rendered = getattr(message, prop)
                    except EmailContentRenderError as exc:
                        self.assertNotIn(self.CONFIDENTIAL, str(exc))
                    else:
                        self.fail(
                            f"{prop} returned a body instead of failing: {rendered!r}"
                        )

    def test_failing_email_body_is_logged(self):
        message = self._notification_message()

        with self._broken_email_body(), self.assertLogs(
            "messaging.models", level="ERROR"
        ) as captured:
            with self.assertRaises(EmailContentRenderError):
                message.render_email_content
            with self.assertRaises(EmailContentRenderError):
                message.render_email_content_html

        self.assertTrue(
            any("render_email_content failed" in line for line in captured.output),
            captured.output,
        )

    def test_failing_email_body_fails_the_send_without_sending(self):
        """The existing pipeline records the failure and sends nothing."""
        MessagingProvider.objects.create(
            name="email",
            communication_method=CommunicationMethod.email,
            from_email="noreply@example.com",
            is_active=True,
            priority=0,
        )
        message = self._notification_message(save=True)

        with self._broken_email_body(), patch(
            "messaging.providers.email.EmailWithInlineImages"
        ) as email_cls:
            # The provider raises; the channel helper records it and reports
            # failure rather than retrying the message.
            self.assertFalse(_send_with_channel(message, CommunicationMethod.email))
            # The Celery task turns that into a recorded failed message.
            send_message.apply(args=[message.pk], task_id="local-eager-test")
            email_cls.assert_not_called()

        message.refresh_from_db()
        self.assertEqual(message.status, MessageStatus.failed)
        self.assertIn("Unable to send message using email", message.error_message)
        self.assertIn("Unable to render e-mail body", message.task_logs)
        self.assertNotIn(self.CONFIDENTIAL, message.task_logs)
        self.assertEqual(message.provider_name, "")
        self.assertIsNone(message.sent_at)

    def test_sms_whatsapp_and_in_app_content_still_carry_the_message(self):
        """The failure is contained to the e-mail channel."""
        message = self._notification_message()

        with self._broken_email_body():
            self.assertIn(self.CONFIDENTIAL, message.render_content)
            self.assertIn(self.CONFIDENTIAL, message.render_content_sms)
            self.assertIn(self.CONFIDENTIAL, message.render_content_html)
            # SMS keeps its documented shape: shared body + label + link.
            self.assertEqual(
                message.render_content_sms,
                "{}\n{} {}".format(
                    message.render("template_content"),
                    message.action_label,
                    message.access_link,
                ),
            )

    def test_other_templates_keep_the_shared_body_fallback(self):
        """Events without an e-mail-only body are unaffected."""
        # The passphrase events are the only ones that declare no e-mail-only
        # body field (their HTML is the shared `template_content_html`).
        # `your_authentication_code` declares one, so it cannot be used here.
        other = Message(
            sent_to=self.patient,
            template_system_name="encryption_passphrase_for_practitioner",
            communication_method=CommunicationMethod.email,
        )

        with self._broken_email_body():
            self.assertEqual(other.render_email_content, other.render_content)
            self.assertEqual(
                other.render_email_content_html, other.render_content_html
            )
            full_html = other.render_full_html

        self.assertIn("<!DOCTYPE html>", full_html)
        self.assertNotIn("Unable to render full HTML", full_html)

    def test_email_subject_is_overridden_for_the_e_mail_channel_only(self):
        """The e-mail subject matches the heading; shared channels keep theirs."""
        message = self._notification_message()

        self.assertEqual(message.render_email_subject, "You have a new message")
        # The shared subject (push, in-app, WhatsApp) is untouched.
        self.assertEqual(message.render_subject, "New message in consultation")
        # An event without `email_subject` keeps the shared subject.
        other = Message(
            sent_to=self.patient,
            template_system_name="reset_password",
            communication_method=CommunicationMethod.email,
        )
        self.assertEqual(other.render_email_subject, other.render_subject)

    def test_presence_button_follows_confirmation_state(self):
        """Invitation and update e-mails always carry the original `presence` button.

        Only the label changes: "Confirm Your Presence" while the participant has
        not confirmed, "Open Appointment" once they have. The action and the link
        are the shared ones, so both labels open the same destination.
        """
        appointment = Appointment.objects.create(
            consultation=self.consultation,
            scheduled_at=timezone.now() + timedelta(days=1),
            end_expected_at=timezone.now() + timedelta(days=1, minutes=30),
            created_by=self.practitioner,
            type="online",
        )
        participant = Participant.objects.create(appointment=appointment, user=self.patient)

        for event in ("invitation_to_appointment", "appointment_updated"):
            for confirmed, label in (
                (None, "Confirm Your Presence"),
                (False, "Confirm Your Presence"),
                (True, "Open Appointment"),
            ):
                Participant.objects.filter(pk=participant.pk).update(is_confirmed=confirmed)
                message = Message(
                    sent_to=self.patient,
                    template_system_name=event,
                    communication_method=CommunicationMethod.email,
                    content_type=ContentType.objects.get_for_model(Participant),
                    object_id=participant.pk,
                )
                with self.subTest(event=event, is_confirmed=confirmed):
                    self.assertEqual(message.email_action_label, label)
                    # Same action and same URL mechanism as the shared notification.
                    self.assertEqual(message.action, "presence")
                    link = message.access_link
                    self.assertIn("action=presence", link)
                    self.assertIn("id=%s" % participant.pk, link)
                    self.assertIn("model=consultations.Participant", link)
                    html = message.render_full_html
                    self.assertIn(">%s</a>" % label, html)
                    self.assertIn('href="%s"' % link.replace("&", "&amp;"), html)
                    self.assertIn("%s: %s" % (label, link), message.render_email_content)
                    # The shared label (SMS, WhatsApp, in-app) is never affected.
                    self.assertEqual(message.action_label, "Confirm your presence")

    def test_email_subjects_match_their_headings(self):
        """Every e-mail-only subject says what the e-mail heading says."""
        norm = lambda text: " ".join(str(text).lower().split())
        checked = {}
        for event, spec in DEFAULT_NOTIFICATION_MESSAGES.items():
            # `consultation_assigned` has a conditional subject, covered by its own test.
            if "email_subject" not in spec or "{%" in str(spec["email_subject"]):
                continue
            message = Message(
                sent_to=self.patient,
                template_system_name=event,
                communication_method=CommunicationMethod.email,
            )
            with self.subTest(event=event):
                self.assertEqual(
                    norm(message.render_email_subject), norm(spec["email_heading"])
                )
                # The shared subject (push, in-app, WhatsApp) is never replaced.
                shared = str(spec["template_subject"])
                if "{{" not in shared:
                    self.assertEqual(message.render_subject, shared)
            checked[event] = str(message.render_email_subject)
        self.assertEqual(
            checked["invitation_to_appointment"], "Your appointment has been scheduled"
        )
        self.assertEqual(
            checked["appointment_updated"], "Your appointment has been rescheduled"
        )


class ReminderEmailPresentationTests(TenantTestCase):
    """Time format, consultation ID, reschedule display, assignment wording,
    reminder wording, illustration and the ongoing-invitation window."""

    START = datetime(2026, 11, 2, 23, 0, tzinfo=dt_timezone.utc)  # 4:30 AM IST, 3 Nov

    def setUp(self):
        self.organisation = Organisation.objects.create(name="WaruWenJo", is_main=True)
        make = lambda email, first, last, doctor=False: User.objects.create_user(
            email=email, first_name=first, last_name=last, is_practitioner=doctor,
            communication_method=CommunicationMethod.email,
            main_organisation=self.organisation, timezone="Asia/Kolkata",
        )
        self.doctor = make("doc@example.com", "Priya", "Doc", True)
        self.patient = make("pat@example.com", "Marie", "Pat")
        self.consultation = Consultation.objects.create(
            title="Dermatology", created_by=self.doctor, owned_by=self.doctor,
            beneficiary=self.patient,
        )
        self.appointment = self._appointment(self.consultation, self.START)
        self.p_patient = Participant.objects.create(appointment=self.appointment, user=self.patient)
        self.p_doctor = Participant.objects.create(
            appointment=self.appointment, user=self.doctor, is_confirmed=True
        )

    def _appointment(self, consultation, start, **kwargs):
        return Appointment.objects.create(
            consultation=consultation, scheduled_at=start,
            end_expected_at=start + timedelta(minutes=30),
            created_by=self.doctor, type="online", **kwargs,
        )

    def _message(self, event, participant, user=None):
        return Message(
            sent_to=user or participant.user, template_system_name=event,
            communication_method=CommunicationMethod.email,
            content_type=ContentType.objects.get_for_model(Participant),
            object_id=participant.pk,
        )

    PARTICIPANT_EVENTS = (
        "invitation_to_appointment", "invitation_to_ongoing_appointment",
        "appointment_updated", "appointment_cancelled",
        "appointment_first_reminder", "appointment_last_reminder",
    )

    def test_times_show_am_pm_timezone_and_consultation_id(self):
        for event in self.PARTICIPANT_EVENTS:
            for participant in (self.p_patient, self.p_doctor):
                message = self._message(event, participant)
                with self.subTest(event=event, role=participant.user.is_practitioner):
                    text = message.render_email_content
                    html = message.render_full_html
                    self.assertIn("4:30 AM – 5:00 AM (IST)", text)
                    self.assertIn("Consultation ID: %s" % self.consultation.pk, text)
                    self.assertIn("4:30 AM", html)
                    self.assertIn("(IST)", html)
                    self.assertIn(">Consultation ID<", html)
                    self.assertNotIn("None", text)
                    self.assertNotRegex(text, r"\b04:30\b")

    def test_consultation_id_is_omitted_for_temporary_consultations(self):
        temporary = Consultation.objects.create(
            title="Appointment chat", created_by=self.doctor, owned_by=self.doctor,
            temporary=True,
        )
        appointment = self._appointment(temporary, self.START)
        participant = Participant.objects.create(appointment=appointment, user=self.patient)
        text = self._message("invitation_to_appointment", participant).render_email_content
        self.assertNotIn("Consultation ID", text)
        self.assertIn("4:30 AM – 5:00 AM (IST)", text)

    def test_rescheduled_email_shows_previous_and_new_schedule(self):
        previous = datetime(2026, 11, 1, 6, 30, tzinfo=dt_timezone.utc)  # 12:00 PM IST
        Appointment.objects.filter(pk=self.appointment.pk).update(previous_scheduled_at=previous)
        participant = Participant.objects.get(pk=self.p_patient.pk)
        message = self._message("appointment_updated", participant)
        text = message.render_email_content
        self.assertIn("Previous date: Sunday, 1 November 2026", text)
        self.assertIn("Previous time: 12:00 PM (IST)", text)
        self.assertIn("New date: Tuesday, 3 November 2026", text)
        self.assertIn("New time: 4:30 AM – 5:00 AM (IST)", text)
        self.assertIn("Consultation ID: %s" % self.consultation.pk, text)
        html = message.render_full_html
        self.assertIn("line-through", html)
        self.assertIn("Previous date", html)
        # Without a known previous time only the new schedule is shown.
        Appointment.objects.filter(pk=self.appointment.pk).update(previous_scheduled_at=None)
        text = self._message(
            "appointment_updated", Participant.objects.get(pk=self.p_patient.pk)
        ).render_email_content
        self.assertNotIn("Previous", text)
        self.assertIn("New date: Tuesday, 3 November 2026", text)

    def _assigned(self, consultation):
        return Message(
            sent_to=self.patient, template_system_name="consultation_assigned",
            communication_method=CommunicationMethod.email,
            content_type=ContentType.objects.get_for_model(Consultation),
            object_id=consultation.pk,
        )

    def test_consultation_assigned_wording_follows_the_appointment(self):
        with_appointment = self._assigned(self.consultation)
        self.assertEqual(with_appointment.render_email_subject, "A consultation is available for you")
        text, html = with_appointment.render_email_content, with_appointment.render_full_html
        self.assertIn("booked and confirmed", text)
        self.assertIn("Patient: Marie Pat", text)
        self.assertIn("Practitioner: Priya Doc", text)
        self.assertNotIn("Created by", text)
        self.assertIn("Consultation ID: %s" % self.consultation.pk, text)
        self.assertIn("Time: 4:30 AM – 5:00 AM (IST)", text)
        self.assertIn("Booking confirmed", html)
        self.assertIn("A Consultation Is Available for You", html)
        self.assertIn(">Patient<", html)
        self.assertIn("Marie Pat", html)
        self.assertIn(">Practitioner<", html)
        self.assertIn("Priya Doc", html)
        self.assertNotIn(">Created by<", html)
        self.assertIn("4:30 AM", html)
        self.assertIn("(IST)", html)
        self.assertIn("Before you join", html)

        bare = Consultation.objects.create(
            title="No appointment yet", created_by=self.doctor, owned_by=self.doctor,
            beneficiary=self.patient,
        )
        without = self._assigned(bare)
        self.assertEqual(without.render_email_subject, "A consultation is available for you")
        text, html = without.render_email_content, without.render_full_html
        self.assertNotIn("booked and confirmed", text)
        self.assertIn("A consultation is now available for you", text)
        self.assertIn("Patient: Marie Pat", text)
        self.assertIn("Practitioner: Priya Doc", text)
        self.assertNotIn("Date:", text)
        self.assertIn("Consultation ID: %s" % bare.pk, text)
        self.assertIn("A Consultation Is Available for You", html)
        self.assertIn("Consultation available", html)
        self.assertNotIn("Booking confirmed", html)
        self.assertNotIn("assigned", html.lower().split("<body")[1])
        self.assertNotIn("Before you join", html)
        self.assertNotIn("None", text)

    def test_consultation_assigned_names_the_creator_only_when_it_adds_information(self):
        """`created_by` is shown only when it is neither the patient nor the practitioner."""
        third = User.objects.create_user(
            email="creator@example.com", first_name="Cora", last_name="Creator",
            communication_method=CommunicationMethod.email,
            main_organisation=self.organisation, timezone="Asia/Kolkata",
        )
        for creator, expected in ((third, True), (self.doctor, False), (self.patient, False)):
            consultation = Consultation.objects.create(
                title="Who created it", created_by=creator, owned_by=self.doctor,
                beneficiary=self.patient,
            )
            message = self._assigned(consultation)
            with self.subTest(creator=creator.first_name):
                text, html = message.render_email_content, message.render_full_html
                self.assertEqual("Created by: Cora Creator" in text, expected)
                self.assertEqual("Cora Creator" in html, expected)
                # the recipient stays the beneficiary, and the roles stay labelled
                self.assertEqual(message.sent_to, self.patient)
                self.assertIn("Patient: Marie Pat", text)
                self.assertIn("Practitioner: Priya Doc", text)

    def test_reminder_wording_matches_the_configured_timings(self):
        with override_config(
            appointment_first_reminder="240", appointment_last_reminder="30",
            appointment_early_join_minutes=10,
        ):
            first = self._message("appointment_first_reminder", self.p_patient)
            last = self._message("appointment_last_reminder", self.p_doctor)
            text = first.render_email_content
            self.assertIn("scheduled to start in about 4 hours", text)
            self.assertIn("opens 10 minutes before the scheduled start", text)
            text = last.render_email_content
            self.assertIn("starts at 4:30 AM (IST), in about 30 minutes", text)
            self.assertIn("opens 10 minutes before the scheduled start", text)
            self.assertNotIn("starting now", text)
            self.assertEqual(last.email_action_label, "Join Consultation")
            self.assertEqual(first.email_action_label, first.action_label)

    def test_ongoing_invitation_uses_starting_soon_wording(self):
        message = self._message("invitation_to_ongoing_appointment", self.p_patient)
        self.assertEqual(message.render_email_subject, "A consultation is starting soon")
        self.assertIn("A Consultation Is Starting Soon", message.render_full_html)
        self.assertNotIn("starting now", message.render_email_content)

    def test_common_illustration_is_the_same_for_patient_and_practitioner(self):
        import struct

        assets = []
        for participant in (self.p_patient, self.p_doctor):
            message = self._message("invitation_to_appointment", participant)
            data, mime, cid = message.get_email_illustration()
            assets.append(data)
            self.assertEqual(mime, "image/png")
            self.assertIn('src="cid:%s"' % cid, message.render_full_html)
        self.assertEqual(assets[0], assets[1])
        width, height, depth, colour_type = struct.unpack(">IIBB", assets[0][16:26])
        self.assertEqual((width, height), (400, 268))
        self.assertEqual(colour_type, 6)  # RGBA: transparent background
        self.assertLess(len(assets[0]), 60_000)

    def test_cancelled_keeps_shared_and_email_specific_html(self):
        spec = DEFAULT_NOTIFICATION_MESSAGES["appointment_cancelled"]
        for key in ("template_subject", "template_content", "template_content_html",
                    "email_template_content", "email_template_content_html"):
            self.assertIn(key, spec)
        message = self._message("appointment_cancelled", self.p_patient)
        self.assertIn("cancelled", message.render_content_html)  # shared / in-app body
        self.assertIn("cancelled", message.render_full_html)

    def test_ongoing_invitation_window_follows_early_join_not_last_reminder(self):
        """`handle_invites` uses the early-join minutes, so a 30-minute last
        reminder does not widen the ongoing-invitation window."""
        from consultations.models import AppointmentStatus
        from consultations.tasks import handle_invites

        def invite_event(minutes_ahead):
            start = timezone.now() + timedelta(minutes=minutes_ahead)
            appointment = self._appointment(
                self.consultation, start, status=AppointmentStatus.scheduled
            )
            Participant.objects.create(appointment=appointment, user=self.patient)
            before = Message.objects.count()
            with patch("messaging.signals.send_message"), patch(
                "messaging.signals.async_to_sync"
            ):
                handle_invites(appointment.pk)
            self.assertEqual(Message.objects.count(), before + 1)
            return Message.objects.order_by("-pk").first().template_system_name

        with override_config(appointment_last_reminder="30", appointment_early_join_minutes=10):
            self.assertEqual(invite_event(20), "invitation_to_appointment")
            self.assertEqual(invite_event(5), "invitation_to_ongoing_appointment")
